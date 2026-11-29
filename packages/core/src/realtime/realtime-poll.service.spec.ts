import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { NotificationResponse } from '@dakly/contracts/notifications';

import type {
  NotificationStreamService,
  StreamSession,
  StreamSink,
} from '../notifications/notification-stream.service';
import { RealtimeLimits } from './realtime-limits';
import { RealtimePollService } from './realtime-poll.service';
import {
  REALTIME_MAILBOX_IDLE_MS,
  REALTIME_MAILBOX_MAX_FRAMES,
  REALTIME_MAX_SOCKETS_PER_USER,
  REALTIME_POLL_HOLD_MS,
} from './realtime.config';

const session: StreamSession = {
  storeId: '0198a4f0-0000-7000-8000-000000000001',
  userId: '0198a4f0-0000-7000-8000-000000000002',
  sessionId: '0198a4f0-0000-7000-8000-000000000003',
};
const CHAT = '0198a4f0-0000-7000-8000-0000000000c1';
const ROW = '0198a4f0-0000-7000-8000-0000000000d1';

const notification = (id: string): NotificationResponse => ({
  id,
  type: 'conversation.handed_over',
  category: 'fix_now',
  priority: 1,
  title: 'A chat needs a person',
  body: null,
  actionUrl: '/chats',
  status: 'unread',
  snoozedUntil: null,
  createdAt: '2026-11-29T00:00:00.000Z',
});

type Attachment = { sink: StreamSink; resumedWith: (string | undefined)[]; detached: boolean };
let attachments: Attachment[];
let replay: NotificationResponse[];
let service: RealtimePollService;
let limits: RealtimeLimits;

beforeEach(() => {
  vi.useFakeTimers();
  attachments = [];
  replay = [];
  limits = new RealtimeLimits();
  const stream = {
    attach: (_session: StreamSession, sink: StreamSink) => {
      const attachment: Attachment = { sink, resumedWith: [], detached: false };
      attachments.push(attachment);
      return {
        enqueue: () => undefined,
        resume: (lastId?: string) => {
          attachment.resumedWith.push(lastId);
          if (lastId) replay.forEach((row) => sink.notification(row));
          sink.ready();
        },
        detach: () => (attachment.detached = true),
      };
    },
  } as unknown as NotificationStreamService;
  service = new RealtimePollService(stream, limits);
});
afterEach(() => vi.useRealTimers());

describe('RealtimePollService', () => {
  it('opens a mailbox on the first poll, replays from lastId and answers at once', async () => {
    replay = [notification(ROW)];
    const response = await service.poll(session, { lastId: CHAT });
    expect(attachments[0]?.resumedWith).toEqual([CHAT]);
    expect(response.reset).toBe(false);
    expect(response.frames).toEqual([{ type: 'notification', id: ROW, data: notification(ROW) }]);
  });

  it('holds a poll until a frame arrives and then answers with it', async () => {
    const { pollId } = await service.poll(session, {});
    const held = service.poll(session, { pollId });
    await vi.advanceTimersByTimeAsync(5_000);
    attachments[0]!.sink.inbox(CHAT);
    await vi.advanceTimersByTimeAsync(50);
    await expect(held).resolves.toEqual({
      pollId,
      reset: false,
      frames: [{ type: 'inbox', data: { conversationId: CHAT } }],
    });
  });

  it('answers with no frames after 25 seconds', async () => {
    const { pollId } = await service.poll(session, {});
    const held = service.poll(session, { pollId });
    await vi.advanceTimersByTimeAsync(REALTIME_POLL_HOLD_MS);
    await expect(held).resolves.toEqual({ pollId, reset: false, frames: [] });
  });

  it('keeps frames that arrive between two polls and sends each inbox signal once', async () => {
    const { pollId } = await service.poll(session, {});
    const { sink } = attachments[0]!;
    sink.inbox(CHAT);
    sink.inbox(CHAT);
    sink.notification(notification(ROW));
    const next = await service.poll(session, { pollId });
    expect(next.frames.map((frame) => frame.type)).toEqual(['inbox', 'notification']);
  });

  it('answers reset with a new mailbox when the poll id is unknown', async () => {
    const response = await service.poll(session, { pollId: CHAT, lastId: ROW });
    expect(response.reset).toBe(true);
    expect(response.pollId).not.toBe(CHAT);
    expect(attachments[0]?.resumedWith).toEqual([ROW]);
  });

  it('does not let another user poll a mailbox', async () => {
    const { pollId } = await service.poll(session, {});
    const stranger = { ...session, userId: '0198a4f0-0000-7000-8000-0000000000ff' };
    attachments[0]!.sink.inbox(CHAT);
    const response = await service.poll(stranger, { pollId });
    expect(response.reset).toBe(true);
    expect(response.pollId).not.toBe(pollId);
    expect(response.frames).toEqual([]);
  });

  it('drops a mailbox that stops polling and frees its place', async () => {
    const { pollId } = await service.poll(session, {});
    await vi.advanceTimersByTimeAsync(REALTIME_MAILBOX_IDLE_MS);
    expect(attachments[0]?.detached).toBe(true);
    expect((await service.poll(session, { pollId })).reset).toBe(true);
  });

  it('answers reset instead of growing without end when the client stops polling', async () => {
    const { pollId } = await service.poll(session, {});
    for (let count = 0; count <= REALTIME_MAILBOX_MAX_FRAMES; count++)
      attachments[0]!.sink.notification(
        notification(`0198a4f0-0000-7000-8000-${String(count).padStart(12, '0')}`),
      );
    const response = await service.poll(session, { pollId });
    expect(response).toEqual({ pollId, reset: true, frames: [] });
  });

  it('lets a second poll for the same mailbox take over the first', async () => {
    const { pollId } = await service.poll(session, {});
    const first = service.poll(session, { pollId });
    await vi.advanceTimersByTimeAsync(1_000);
    const second = service.poll(session, { pollId });
    await vi.advanceTimersByTimeAsync(50);
    await expect(first).resolves.toMatchObject({ frames: [] });
    attachments[0]!.sink.inbox(CHAT);
    await vi.advanceTimersByTimeAsync(50);
    await expect(second).resolves.toMatchObject({
      frames: [{ type: 'inbox', data: { conversationId: CHAT } }],
    });
  });

  it('refuses a user who already holds the most sockets and mailboxes', async () => {
    for (let count = 0; count < REALTIME_MAX_SOCKETS_PER_USER; count++)
      await service.poll(session, {});
    await expect(service.poll(session, {})).rejects.toMatchObject({ code: 'REALTIME_FULL' });
  });

  it('answers a poll that is waiting when the server shuts down', async () => {
    const { pollId } = await service.poll(session, {});
    const held = service.poll(session, { pollId });
    await vi.advanceTimersByTimeAsync(10);
    service.beforeApplicationShutdown();
    await vi.advanceTimersByTimeAsync(50);
    await expect(held).resolves.toMatchObject({ frames: [] });
    expect(attachments[0]?.detached).toBe(true);
  });
});
