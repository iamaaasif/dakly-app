import {
  type BeforeApplicationShutdown,
  Inject,
  Injectable,
  Logger,
  type OnApplicationShutdown,
} from '@nestjs/common';
import type { Redis } from 'ioredis';
import { Observable } from 'rxjs';
import { z } from 'zod';

import type { NotificationResponse } from '@dakly/contracts/notifications';

import { ValkeyClient } from '../platform/cache/valkey-client';
import { AccountTransaction } from '../platform/database/account-transaction';
import { SessionsService } from '../sessions/sessions.service';
import { TeamService } from '../team/team.service';
import { NotificationsService } from './notifications.service';

export const STREAM_HEARTBEAT_MS = 25_000;
// Ten times the replay limit, so a replayed row or a relay retry minutes later still finds its id.
export const STREAM_SENT_IDS_LIMIT = 1000;
const CHANNEL_PREFIX = 'notifications:';
// A signal that one chat in a store changed, carrying only its id; the browser reads that chat again.
const INBOX_PREFIX = 'inbox:';
const liveNotificationSchema = z.tuple([z.uuid(), z.uuid()]);

export type StreamSession = { storeId: string; userId: string; sessionId: string };
export type StreamMessage =
  | { type: 'notification'; id: string; data: NotificationResponse }
  | { type: 'inbox'; data: { conversationId: string } }
  | { comment: string };
export type StreamSink = {
  notification: (notification: NotificationResponse) => void;
  inbox: (conversationId: string) => void;
  ready: () => void;
  end: () => void;
  fail: (error: unknown) => void;
};
export type AttachedStream = {
  enqueue: (stepName: string, step: () => Promise<void>) => void;
  resume: (lastId?: string) => void;
  detach: () => void;
};
type Stream = {
  userId: string;
  deliver: (notificationId: string) => void;
  signalInbox: (conversationId: string) => void;
  close: () => void;
};

// Each API process holds one subscriber connection, which Valkey keeps in subscribe mode, and
// fans each store channel out to that store's open streams.
@Injectable()
export class NotificationStreamService implements BeforeApplicationShutdown, OnApplicationShutdown {
  private readonly logger = new Logger(NotificationStreamService.name);
  private readonly streams = new Map<string, Set<Stream>>();
  // Every stream joining a store waits for the store's subscribe, so none reports ready early.
  private readonly subscribing = new Map<string, Promise<unknown>>();
  private subscriber?: Redis;

  constructor(
    @Inject(ValkeyClient) private readonly valkey: ValkeyClient,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
    @Inject(SessionsService) private readonly sessions: SessionsService,
    @Inject(TeamService) private readonly team: TeamService,
    @Inject(AccountTransaction) private readonly accountTransaction: AccountTransaction,
  ) {}

  async announce(storeId: string, notificationId: string, userId: string) {
    await this.valkey.connection.publish(CHANNEL_PREFIX + storeId, `${notificationId} ${userId}`);
  }

  async announceInbox(storeId: string, conversationId: string) {
    await this.valkey.connection.publish(INBOX_PREFIX + storeId, conversationId);
  }

  // The SSE route; RT-4 deletes it with the rest of the Server-Sent Events path.
  open(session: StreamSession, lastEventId?: string): Observable<StreamMessage> {
    return new Observable<StreamMessage>((subscriber) => {
      const attached = this.attach(session, {
        notification: (data) => subscriber.next({ type: 'notification', id: data.id, data }),
        inbox: (conversationId) => subscriber.next({ type: 'inbox', data: { conversationId } }),
        // Tells the client, and the tests, that the stream is subscribed and replayed, since the
        // HTTP headers go out before Valkey confirms the subscription.
        ready: () => subscriber.next({ comment: 'ready' }),
        end: () => subscriber.complete(),
        fail: (error) => subscriber.error(error),
      });
      attached.resume(lastEventId);
      const heartbeat = setInterval(
        () =>
          attached.enqueue('heartbeat', async () => {
            if (await this.isAllowed(session)) subscriber.next({ comment: 'heartbeat' });
            else subscriber.complete();
          }),
        STREAM_HEARTBEAT_MS,
      );
      return () => {
        clearInterval(heartbeat);
        attached.detach();
      };
    });
  }

  // Joins the store's channels and delivers through the sink, one step at a time, so replayed rows
  // go out before live ones and a row goes out once. Nothing live is delivered until `resume`.
  attach(session: StreamSession, sink: StreamSink): AttachedStream {
    const { storeId, userId } = session;
    const sent = new Set<string>();
    let isClosed = false;
    let work = Promise.resolve();
    let resumeGate!: () => void;
    const enqueue = (stepName: string, step: () => Promise<void>) => {
      work = work
        .then(() => (isClosed ? undefined : step()))
        .catch((error: unknown) => {
          // Name and step only: the error message can carry ids or row data.
          this.logger.error(
            `Notification stream failed at ${stepName}: ${error instanceof Error ? error.name : 'unknown error'}`,
          );
          sink.fail(error);
        });
    };
    const send = (notification?: NotificationResponse) => {
      if (!notification || sent.has(notification.id)) return;
      sent.add(notification.id);
      // A Set iterates in insertion order, so this forgets the oldest id.
      if (sent.size > STREAM_SENT_IDS_LIMIT) sent.delete(sent.values().next().value!);
      sink.notification(notification);
    };
    const stream: Stream = {
      userId,
      deliver: (id) =>
        enqueue('live delivery', async () =>
          send(await this.notifications.findForUser(storeId, userId, id)),
        ),
      signalInbox: (conversationId) =>
        enqueue('inbox signal', async () => sink.inbox(conversationId)),
      close: () => sink.end(),
    };
    enqueue('subscribe', () => this.join(storeId, stream));
    const resumed = new Promise<void>((resolve) => (resumeGate = resolve));
    enqueue('wait for resume', () => resumed);
    return {
      enqueue,
      resume: (lastId) => {
        if (lastId)
          enqueue('replay', async () =>
            (await this.notifications.listCreatedAfter(storeId, userId, lastId)).forEach(send),
          );
        enqueue('ready', async () => sink.ready());
        resumeGate();
      },
      detach: () => {
        isClosed = true;
        resumeGate();
        this.leave(storeId, stream);
      },
    };
  }

  // Open streams would otherwise keep the HTTP server from closing on deploy.
  beforeApplicationShutdown() {
    for (const stream of [...this.streams.values()].flatMap((streams) => [...streams]))
      stream.close();
  }

  onApplicationShutdown() {
    this.subscriber?.disconnect();
  }

  private async join(storeId: string, stream: Stream) {
    const streams = this.streams.get(storeId);
    if (streams) {
      streams.add(stream);
      await this.subscribing.get(storeId);
      return;
    }
    this.streams.set(storeId, new Set([stream]));
    const subscribing = this.connection().subscribe(
      CHANNEL_PREFIX + storeId,
      INBOX_PREFIX + storeId,
    );
    this.subscribing.set(storeId, subscribing);
    await subscribing;
  }

  private leave(storeId: string, stream: Stream) {
    const streams = this.streams.get(storeId);
    if (!streams?.delete(stream) || streams.size) return;
    this.streams.delete(storeId);
    this.subscribing.delete(storeId);
    // A dropped connection forgets its channels anyway; nothing waits for this answer.
    void this.subscriber
      ?.unsubscribe(CHANNEL_PREFIX + storeId, INBOX_PREFIX + storeId)
      .catch(() => undefined);
  }

  private connection(): Redis {
    if (this.subscriber) return this.subscriber;
    // The ready check sends INFO, which a connection already in subscribe mode rejects. A subscribe
    // that lands before the check finishes then fails the stream and resets the connection.
    const subscriber = this.valkey.connection.duplicate({ enableReadyCheck: false });
    subscriber.on('error', () => this.logger.error('Valkey subscriber connection failed'));
    subscriber.on('message', (channel: string, message: string) => {
      if (channel.startsWith(INBOX_PREFIX)) {
        const conversationId = z.uuid().safeParse(message);
        if (!conversationId.success) return;
        for (const stream of this.streams.get(channel.slice(INBOX_PREFIX.length)) ?? [])
          stream.signalInbox(conversationId.data);
        return;
      }
      const ids = liveNotificationSchema.safeParse(message.split(' '));
      if (!ids.success) return;
      const [notificationId, userId] = ids.data;
      for (const stream of this.streams.get(channel.slice(CHANNEL_PREFIX.length)) ?? [])
        if (stream.userId === userId) stream.deliver(notificationId);
    });
    this.subscriber = subscriber;
    return subscriber;
  }

  async isAllowed({ storeId, userId, sessionId }: StreamSession) {
    const isActive = await this.accountTransaction.run(userId, () =>
      this.sessions.isActive(userId, sessionId),
    );
    return isActive && (await this.team.accessFor(storeId, userId)) !== undefined;
  }
}
