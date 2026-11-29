import { randomUUID } from 'node:crypto';

import { type BeforeApplicationShutdown, Inject, Injectable } from '@nestjs/common';

import type {
  RealtimePollRequest,
  RealtimePollResponse,
  RealtimeServerFrame,
} from '@dakly/contracts/realtime';

import {
  type AttachedStream,
  NotificationStreamService,
  type StreamSession,
} from '../notifications/notification-stream.service';
import { RealtimeLimits } from './realtime-limits';
import {
  REALTIME_MAILBOX_IDLE_MS,
  REALTIME_MAILBOX_MAX_FRAMES,
  REALTIME_POLL_COALESCE_MS,
  REALTIME_POLL_HOLD_MS,
} from './realtime.config';
import { realtimeError } from './realtime.errors';

type Mailbox = {
  session: StreamSession;
  attached: AttachedStream;
  frames: RealtimeServerFrame[];
  mustReset: boolean;
  // Set while a poll request waits; calling it answers that request now.
  release?: () => void;
  isReady: Promise<void>;
  idleTimer?: NodeJS.Timeout;
};

// The long-poll fallback for networks that block WebSockets. A mailbox is a socket without the
// connection: it joins the same store channels and keeps frames between two requests. It lives in
// this process only, so a poll that reaches another API server finds no mailbox and gets `reset`.
@Injectable()
export class RealtimePollService implements BeforeApplicationShutdown {
  private readonly mailboxes = new Map<string, Mailbox>();

  constructor(
    @Inject(NotificationStreamService) private readonly stream: NotificationStreamService,
    @Inject(RealtimeLimits) private readonly limits: RealtimeLimits,
  ) {}

  async poll(session: StreamSession, request: RealtimePollRequest): Promise<RealtimePollResponse> {
    const known = request.pollId ? this.mailboxes.get(request.pollId) : undefined;
    if (request.pollId && known && sameSession(known.session, session))
      return this.answer(request.pollId, known, { mayWait: true, isLost: false });
    const id = randomUUID();
    const mailbox = this.open(id, session, request.lastId);
    // A poll id this process does not know, or that belongs to someone else, means frames may be lost.
    return this.answer(id, mailbox, { mayWait: false, isLost: request.pollId !== undefined });
  }

  beforeApplicationShutdown() {
    for (const [id, mailbox] of [...this.mailboxes]) {
      mailbox.release?.();
      this.drop(id);
    }
  }

  private async answer(
    id: string,
    mailbox: Mailbox,
    { mayWait, isLost }: { mayWait: boolean; isLost: boolean },
  ): Promise<RealtimePollResponse> {
    clearTimeout(mailbox.idleTimer);
    // A second poll for the same mailbox, such as a client that retried, takes over the first.
    mailbox.release?.();
    await mailbox.isReady;
    // A new mailbox answers at once, so the client learns its poll id and what it missed.
    if (mayWait && !mailbox.frames.length && !mailbox.mustReset) await this.wait(mailbox);
    const frames = mailbox.frames.splice(0);
    const reset = mailbox.mustReset || isLost;
    mailbox.mustReset = false;
    if (this.mailboxes.has(id))
      mailbox.idleTimer = setTimeout(() => this.drop(id), REALTIME_MAILBOX_IDLE_MS);
    return { pollId: id, reset, frames };
  }

  private open(id: string, session: StreamSession, lastId?: string): Mailbox {
    if (!this.limits.reserve(session)) throw realtimeError('REALTIME_FULL');
    let markReady!: () => void;
    const isReady = new Promise<void>((resolve) => (markReady = resolve));
    const push = (frame: RealtimeServerFrame) => {
      if (frame.type === 'inbox' && mailbox.frames.some((held) => sameInbox(held, frame))) return;
      mailbox.frames.push(frame);
      if (mailbox.frames.length > REALTIME_MAILBOX_MAX_FRAMES) {
        // A client that stopped polling would otherwise grow this without end.
        mailbox.frames.length = 0;
        mailbox.mustReset = true;
      }
      mailbox.release?.();
    };
    // A stream that ends before it is ready would leave the request that opened it waiting.
    const stop = () => {
      markReady();
      this.drop(id);
    };
    // The sink only runs after `attach` returns, so `mailbox` exists by then.
    const attached = this.stream.attach(session, {
      notification: (data) => push({ type: 'notification', id: data.id, data }),
      inbox: (conversationId) => push({ type: 'inbox', data: { conversationId } }),
      ready: markReady,
      end: () => stop(),
      fail: () => stop(),
    });
    const mailbox: Mailbox = { session, attached, frames: [], mustReset: false, isReady };
    this.mailboxes.set(id, mailbox);
    attached.resume(lastId);
    return mailbox;
  }

  private wait(mailbox: Mailbox): Promise<void> {
    return new Promise((resolve) => {
      let isDone = false;
      const release = () => setTimeout(done, REALTIME_POLL_COALESCE_MS);
      const hold = setTimeout(done, REALTIME_POLL_HOLD_MS);
      function done() {
        if (isDone) return;
        isDone = true;
        clearTimeout(hold);
        // A newer poll may already have taken over the mailbox.
        if (mailbox.release === release) mailbox.release = undefined;
        resolve();
      }
      mailbox.release = release;
    });
  }

  private drop(id: string) {
    const mailbox = this.mailboxes.get(id);
    if (!mailbox) return;
    this.mailboxes.delete(id);
    clearTimeout(mailbox.idleTimer);
    mailbox.attached.detach();
    this.limits.release(mailbox.session);
  }
}

function sameSession(a: StreamSession, b: StreamSession) {
  return a.sessionId === b.sessionId && a.userId === b.userId && a.storeId === b.storeId;
}

function sameInbox(held: RealtimeServerFrame, frame: RealtimeServerFrame) {
  return (
    held.type === 'inbox' &&
    frame.type === 'inbox' &&
    held.data.conversationId === frame.data.conversationId
  );
}
