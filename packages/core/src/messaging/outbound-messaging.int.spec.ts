import 'reflect-metadata';
import { randomUUID } from 'node:crypto';

import { BullModule, getQueueToken } from '@nestjs/bullmq';
import { Module, type INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { Queue } from 'bullmq';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';

import { MetaRequestError } from '@dakly/providers/channel/channel-driver';
import { FakeMetaChannelDriver } from '@dakly/providers/channel/meta/fake-meta-channel-driver';

import { OwnerIsolationFixture } from '../../test/owner-isolation-fixture';
import { ChannelConnectionsService } from '../channels/channel-connections.service';
import { Clock } from '../platform/clock';
import { loadEnv, resetEnvForTests } from '../platform/config/env';
import { EnvelopeEncryption } from '../platform/crypto/envelope-encryption';
import { DatabaseModule } from '../platform/database/database.module';
import { StoreTransaction } from '../platform/database/store-transaction';
import { OutboxRelayModule } from '../platform/outbox/outbox-relay.module';
import { OutboxRelayService } from '../platform/outbox/outbox-relay.service';
import { QUEUES } from '../platform/queue/queues';
import { toRedisConnection } from '../platform/queue/redis-connection';
import { DAY_MS, MINUTE_MS } from '../platform/time';
import { StoresService } from '../stores/stores.service';
import { ChannelDispatchService } from './channel-dispatch.service';
import { SendMessageJob } from './jobs/send-message.job';
import { MessagingModule } from './messaging.module';
import { MessagingService } from './messaging.service';
import { OutboundMessagingRepository } from './outbound-messaging.repository';
import type { OutgoingChannelMessage } from './outgoing-channel-message';
import { WebsiteVisitorMessagingService } from './website-visitor-messaging.service';
import { WebsiteVisitorSignalsService } from './website-visitor-signals.service';

const f = new OwnerIsolationFixture();
const now = new Date('2026-11-19T03:00:00Z');
let app: INestApplicationContext;
let messaging: MessagingService;
let dispatch: ChannelDispatchService;
let queue: Queue;

beforeAll(async () => {
  vi.stubEnv('META_CHANNEL_DRIVER', 'fake');
  vi.stubEnv('META_OAUTH_REDIRECT_URI', 'http://localhost:3000/integrations/meta');
  resetEnvForTests();
  await f.setup();
  await chatsEnabled(true);
  await f.connection.pool.query("update memberships set built_in_role = 'owner' where id = $1", [
    f.memberA,
  ]);
  class TestModule {}
  Module({
    imports: [
      DatabaseModule,
      MessagingModule,
      BullModule.forRoot({
        connection: toRedisConnection(loadEnv().REDIS_URL),
        prefix: `chat-2-test-${f.a}`,
      }),
      OutboxRelayModule,
    ],
    providers: [SendMessageJob],
  })(TestModule);
  app = await NestFactory.createApplicationContext(TestModule, { logger: false });
  messaging = app.get(MessagingService);
  dispatch = app.get(ChannelDispatchService);
  queue = app.get(getQueueToken(QUEUES.outbound));
});

afterEach(() => vi.restoreAllMocks());

afterAll(async () => {
  try {
    await queue?.obliterate({ force: true });
    await app?.close();
    for (const table of [
      'notifications',
      'outbox_events',
      'messages',
      'conversations',
      'contact_identities',
    ])
      await f.connection.pool.query(`delete from ${table} where store_id = any($1::uuid[])`, [
        [f.a, f.b],
      ]);
  } finally {
    vi.unstubAllEnvs();
    resetEnvForTests();
    await f.close();
  }
});

async function queuedReply(
  actor: OutgoingChannelMessage['actor'] = { kind: 'ai', aiRunId: randomUUID() },
  category: OutgoingChannelMessage['category'] = 'staff_reply',
) {
  const storeId = f.a;
  vi.spyOn(app.get(Clock), 'now').mockReturnValue(now);
  const connectionId = randomUUID();
  const secret = app
    .get(EnvelopeEncryption)
    .encrypt(
      { owner: 'store', storeId, purpose: 'channel-access-token' },
      Buffer.from('fixture-page-credential'),
    );
  const { pool } = f.connection;
  await pool.query(
    `insert into channel_connections (id, store_id, kind, external_account_id, display_name,
      connected_at, access_token_ciphertext, key_version)
    values ($1::uuid, $2, 'facebook_page', $1::text, 'Send fixture', $3, $4, $5)`,
    [
      connectionId,
      storeId,
      new Date(now.getTime() - 4 * MINUTE_MS),
      secret.ciphertext,
      secret.keyVersion,
    ],
  );
  await expect(
    messaging.receiveInboundMessage(storeId, {
      kind: 'facebook_page',
      externalAccountId: connectionId,
      externalSenderId: 'sender-fixture',
      externalMessageId: 'inbound-fixture',
      content: 'দাম কত?',
      attachments: [],
      sentAt: now,
      receivedAt: now,
    }),
  ).resolves.toBe('stored');
  const {
    rows: [identity],
  } = await pool.query<{ id: string; contact_id: string }>(
    'select id, contact_id from contact_identities where store_id = $1 and channel_connection_id = $2',
    [storeId, connectionId],
  );
  const { messageId } = await messaging.queueChannelMessage(storeId, {
    channel: 'messenger',
    connectionId,
    identityId: identity!.id,
    contactId: identity!.contact_id,
    category,
    content: 'জি, পণ্যটি আছে।',
    operationKey: randomUUID(),
    actor,
  });
  return { connectionId, messageId, contactId: identity!.contact_id, identityId: identity!.id };
}

async function recordRecovery() {
  await f.connection.pool.query(
    "update stores set settings=jsonb_set(settings, '{workInvalidBefore}', to_jsonb($2::text)) where id=$1",
    [f.a, now.toISOString()],
  );
}

async function clearRecovery() {
  await f.connection.pool.query(
    "update stores set settings=settings-'workInvalidBefore' where id=$1",
    [f.a],
  );
}

async function queuedWidgetReply(storeId: string, existingConnectionId?: string) {
  const connectionId = existingConnectionId ?? randomUUID();
  const visitorId = randomUUID();
  const { pool } = f.connection;
  if (!existingConnectionId)
    await pool.query(
      `insert into channel_connections (id, store_id, kind, external_account_id, display_name, connected_at)
     values ($1::uuid, $2, 'website', $1::text, 'Widget fixture', now())`,
      [connectionId, storeId],
    );
  await app.get(WebsiteVisitorMessagingService).receive(
    storeId,
    {
      channelConnectionId: connectionId,
      visitorId,
      clientMessageId: randomUUID(),
      text: 'Is this available?',
      photos: [],
    },
    now,
  );
  const {
    rows: [identity],
  } = await pool.query<{ id: string; contact_id: string }>(
    'select id, contact_id from contact_identities where store_id = $1 and channel_connection_id = $2',
    [storeId, connectionId],
  );
  const { messageId } = await messaging.queueChannelMessage(storeId, {
    channel: 'website',
    connectionId,
    identityId: identity!.id,
    contactId: identity!.contact_id,
    category: 'transactional',
    content: 'Yes, it is available.',
    operationKey: randomUUID(),
    actor: { kind: 'system' },
  });
  return { messageId, connectionId };
}

async function chatsEnabled(enabled: boolean) {
  await f.connection.pool.query('update stores set extensions = $1 where id = $2', [
    enabled ? ['chats'] : [],
    f.a,
  ]);
}

async function waitForBlockedStoreOperation(pid: number) {
  await vi.waitFor(async () => {
    const {
      rows: [lock],
    } = await f.connection.pool.query<{ blocked: boolean }>(
      'select exists(select 1 from pg_stat_activity where $1 = any(pg_blocking_pids(pid))) as blocked',
      [pid],
    );
    expect(lock?.blocked).toBe(true);
  });
}

it('submits a queued reply once outside the database transaction', async () => {
  const { messageId } = await queuedReply();
  const calls: { inside: boolean; operationKey: string }[] = [];
  const transaction = app.get(StoreTransaction);
  vi.spyOn(FakeMetaChannelDriver.prototype, 'send').mockImplementation(async (_, message) => {
    calls.push({ inside: transaction.isOpen(), operationKey: message.operationKey });
    vi.mocked(app.get(Clock).now).mockReturnValue(new Date(now.getTime() + MINUTE_MS));
    return { externalMessageId: `fake-${messageId}` };
  });
  await dispatch.sendQueuedMessage(f.b, messageId);
  expect(await f.row('messages', messageId)).toMatchObject({ status: 'queued' });
  await app.get(OutboxRelayService).relay();
  const waiting = await queue.getWaiting();
  const job = waiting.find(({ data }) => data.payload.messageId === messageId);
  expect(job?.data).toMatchObject({ storeId: f.a, payload: { messageId } });
  const handler = app.get(SendMessageJob);
  await Promise.all([handler.handle(job!.data), handler.handle(job!.data)]);
  expect(calls).toEqual([{ inside: false, operationKey: messageId }]);
  const sent = await f.row('messages', messageId);
  expect(sent).toMatchObject({ status: 'sent', external_id: `fake-${messageId}` });
  expect(new Date(String(sent.sent_at))).toEqual(new Date(now.getTime() + MINUTE_MS));
});

it('never submits twice if the worker lost its result after provider acceptance', async () => {
  const { messageId } = await queuedReply();
  const provider = vi.spyOn(FakeMetaChannelDriver.prototype, 'send').mockResolvedValue({
    externalMessageId: `fake-${messageId}`,
  });
  vi.spyOn(app.get(OutboundMessagingRepository), 'finish').mockRejectedValueOnce(
    new Error('Database connection lost'),
  );
  await expect(dispatch.sendQueuedMessage(f.a, messageId)).rejects.toThrow(
    'Database connection lost',
  );
  await dispatch.sendQueuedMessage(f.a, messageId);
  expect(provider).toHaveBeenCalledTimes(1);
  expect(await f.row('messages', messageId)).toMatchObject({
    status: 'queued',
    error_code: 'send_unconfirmed',
  });
});

it('can retry a credential lookup failure before making a provider attempt', async () => {
  const { messageId } = await queuedReply();
  vi.spyOn(app.get(ChannelConnectionsService), 'prepareMetaSend').mockRejectedValueOnce(
    new Error('Credential lookup unavailable'),
  );
  const provider = vi.spyOn(FakeMetaChannelDriver.prototype, 'send').mockResolvedValue({
    externalMessageId: `fake-${messageId}`,
  });
  await expect(dispatch.sendQueuedMessage(f.a, messageId)).rejects.toThrow(
    'Credential lookup unavailable',
  );
  expect(await f.row('messages', messageId)).toMatchObject({
    status: 'queued',
    error_code: null,
  });
  await dispatch.sendQueuedMessage(f.a, messageId);
  expect(provider).toHaveBeenCalledTimes(1);
  expect(await f.row('messages', messageId)).toMatchObject({ status: 'sent' });
});

it('orders a transactional send after a concurrent channel disconnect', async () => {
  const { connectionId, messageId } = await queuedReply({ kind: 'system' }, 'transactional');
  const provider = vi.spyOn(FakeMetaChannelDriver.prototype, 'send');
  const { pool } = f.connection;
  const blocker = await pool.connect();
  try {
    await blocker.query('begin');
    const {
      rows: [connection],
    } = await blocker.query<{ pid: number }>(
      'select pg_backend_pid() as pid from stores where id = $1 for no key update',
      [f.a],
    );
    await Promise.all([
      dispatch.sendQueuedMessage(f.a, messageId),
      (async () => {
        await waitForBlockedStoreOperation(connection!.pid);
        await blocker.query(
          "update channel_connections set status = 'disconnected' where id = $1",
          [connectionId],
        );
        await blocker.query('commit');
      })(),
    ]);
  } finally {
    await blocker.query('rollback');
    blocker.release();
  }
  expect(await f.row('messages', messageId)).toMatchObject({
    status: 'failed',
    error_code: 'channel_not_connected',
  });
  expect(provider).not.toHaveBeenCalled();
});

it('keeps an uncertain send pending across a worker retry', async () => {
  const { messageId } = await queuedReply();
  const provider = vi
    .spyOn(FakeMetaChannelDriver.prototype, 'send')
    .mockRejectedValue(new MetaRequestError('unavailable'));
  await dispatch.sendQueuedMessage(f.a, messageId);
  await dispatch.sendQueuedMessage(f.a, messageId);
  expect(provider).toHaveBeenCalledTimes(1);
  expect(await f.row('messages', messageId)).toMatchObject({
    status: 'queued',
    external_id: null,
    error_code: 'send_unconfirmed',
  });
});

it('fails the message and tells the owner when the provider rejects the credential', async () => {
  const { connectionId, messageId } = await queuedReply();
  vi.spyOn(FakeMetaChannelDriver.prototype, 'send').mockRejectedValue(
    new MetaRequestError('auth_error'),
  );
  await dispatch.sendQueuedMessage(f.a, messageId);
  expect(await f.row('channel_connections', connectionId)).toMatchObject({
    status: 'needs_reconnect',
  });
  expect(await f.row('messages', messageId)).toMatchObject({ status: 'failed' });
  const notices = await f.connection.pool.query(
    'select type, user_id from notifications where store_id = $1',
    [f.a],
  );
  expect(notices.rows).toContainEqual({ type: 'channel.needs_reconnect', user_id: f.userA });
});

it.each(['staff_reply', 'transactional'] as const)(
  'discards queued %s messages during closure and on retry after recovery',
  async (category) => {
    const { messageId } = await queuedReply({ kind: 'system' }, category);
    const provider = vi.spyOn(FakeMetaChannelDriver.prototype, 'send');
    const { pool } = f.connection;
    await pool.query(
      "update stores set status = 'closing', delete_after = now() + interval '30 days' where id = $1",
      [f.a],
    );
    try {
      await dispatch.sendQueuedMessage(f.a, messageId);
      expect(await f.row('messages', messageId)).toMatchObject({
        status: 'failed',
        error_code: 'store_inactive',
      });
    } finally {
      await pool.query("update stores set status = 'active', delete_after = null where id = $1", [
        f.a,
      ]);
    }
    await dispatch.sendQueuedMessage(f.a, messageId);
    expect(provider).not.toHaveBeenCalled();
  },
);

it('fails a queued widget reply during closure and never delivers its retry after recovery', async () => {
  vi.spyOn(app.get(Clock), 'now').mockReturnValue(now);
  const { messageId, connectionId } = await queuedWidgetReply(f.a);
  const delayed = await queuedWidgetReply(f.a, connectionId);
  const other = await queuedWidgetReply(f.b);
  const signals = vi.spyOn(app.get(WebsiteVisitorSignalsService), 'replyDelivered');
  const { pool } = f.connection;
  await pool.query(
    "update stores set status = 'closing', delete_after = now() + interval '30 days' where id = $1",
    [f.a],
  );
  try {
    await dispatch.sendQueuedMessage(f.b, messageId);
    expect(await f.row('messages', messageId)).toMatchObject({ status: 'queued' });

    await dispatch.sendQueuedMessage(f.a, messageId);
    await dispatch.sendQueuedMessage(f.b, other.messageId);
    expect(await f.row('messages', messageId)).toMatchObject({
      status: 'failed',
      error_code: 'store_inactive',
    });
    expect(await f.row('messages', other.messageId)).toMatchObject({ status: 'sent' });
  } finally {
    await pool.query("update stores set status = 'active', delete_after = null where id = $1", [
      f.a,
    ]);
  }

  await recordRecovery();
  try {
    vi.mocked(app.get(Clock).now).mockReturnValue(new Date(now.getTime() + MINUTE_MS));
    const fresh = await queuedWidgetReply(f.a, connectionId);
    await dispatch.sendQueuedMessage(f.a, messageId);
    await dispatch.sendQueuedMessage(f.a, delayed.messageId);
    await dispatch.sendQueuedMessage(f.a, fresh.messageId);
    expect(await f.row('messages', messageId)).toMatchObject({ status: 'failed' });
    expect(await f.row('messages', delayed.messageId)).toMatchObject({
      status: 'failed',
      error_code: 'store_inactive',
    });
    expect(await f.row('messages', fresh.messageId)).toMatchObject({ status: 'sent' });
    expect(signals.mock.calls.map(([shop, , id]) => ({ shop, id }))).toEqual([
      { shop: f.b, id: other.messageId },
      { shop: f.a, id: fresh.messageId },
    ]);
  } finally {
    await clearRecovery();
  }
});

it('fails a delayed system Meta reply after recovery without submitting to Meta', async () => {
  const { messageId } = await queuedReply({ kind: 'system' }, 'transactional');
  const provider = vi.spyOn(FakeMetaChannelDriver.prototype, 'send');
  await recordRecovery();
  try {
    await dispatch.sendQueuedMessage(f.b, messageId);
    expect(await f.row('messages', messageId)).toMatchObject({ status: 'queued' });
    await app.get(OutboxRelayService).relay();
    const job = (await queue.getWaiting()).find(({ data }) => data.payload.messageId === messageId);
    expect(job?.data).toMatchObject({ storeId: f.a, payload: { messageId } });
    const handler = app.get(SendMessageJob);
    await handler.handle(job!.data);
    await handler.handle(job!.data);
    expect(await f.row('messages', messageId)).toMatchObject({
      status: 'failed',
      error_code: 'store_inactive',
    });
    expect(provider).not.toHaveBeenCalled();
  } finally {
    await clearRecovery();
  }
});

it.each(['before submission', 'after submission'] as const)(
  'handles recovery %s of a queued system Meta reply',
  async (recovery) => {
    const { messageId } = await queuedReply({ kind: 'system' }, 'transactional');
    const transaction = app.get(StoreTransaction);
    const stores = app.get(StoresService);
    const isActive = stores.isActive.bind(stores);
    vi.spyOn(stores, 'isActive').mockImplementation(async (storeId, originatedAt) => {
      if (recovery === 'before submission' && !transaction.isOpen()) await recordRecovery();
      return isActive(storeId, originatedAt);
    });
    const provider = vi
      .spyOn(FakeMetaChannelDriver.prototype, 'send')
      .mockImplementation(async () => {
        if (recovery === 'after submission') await recordRecovery();
        return { externalMessageId: `fake-${messageId}` };
      });
    try {
      await dispatch.sendQueuedMessage(f.a, messageId);
      await dispatch.sendQueuedMessage(f.a, messageId);
      if (recovery === 'before submission') {
        expect(provider).not.toHaveBeenCalled();
        expect(await f.row('messages', messageId)).toMatchObject({
          status: 'failed',
          error_code: 'store_inactive',
        });
      } else {
        expect(provider).toHaveBeenCalledTimes(1);
        expect(await f.row('messages', messageId)).toMatchObject({
          status: 'sent',
          external_id: `fake-${messageId}`,
        });
      }
    } finally {
      await clearRecovery();
    }
  },
);

it('records a synchronous system Meta receipt across recovery without queuing a send job', async () => {
  const { connectionId, contactId, identityId } = await queuedReply();
  const input = {
    channel: 'messenger' as const,
    category: 'transactional' as const,
    connectionId,
    contactId,
    identityId,
    originatedAt: now,
    operationKey: randomUUID(),
    content: 'Your order is ready.',
  };
  const externalMessageId = randomUUID();
  const provider = vi
    .spyOn(FakeMetaChannelDriver.prototype, 'send')
    .mockImplementation(async () => {
      await recordRecovery();
      return { externalMessageId };
    });
  try {
    await expect(messaging.sendCampaignMessage(f.a, input)).resolves.toEqual({
      status: 'sent',
      externalMessageId,
    });
    const { operationKey: messageId } = provider.mock.calls[0]![1];
    expect(await f.row('messages', messageId)).toMatchObject({
      status: 'sent',
      external_id: externalMessageId,
    });
    const { rowCount } = await f.connection.pool.query(
      "select 1 from outbox_events where store_id=$1 and type='message.send_requested' and payload->>'messageId'=$2",
      [f.a, messageId],
    );
    expect(rowCount).toBe(0);
    await expect(messaging.sendCampaignMessage(f.a, input)).resolves.toEqual({
      status: 'unconfirmed',
    });
    expect(provider).toHaveBeenCalledTimes(1);
  } finally {
    await clearRecovery();
  }
});

it('refuses an old synchronous Meta submission even if its message row was saved after recovery', async () => {
  const { connectionId, contactId, identityId } = await queuedReply();
  const provider = vi.spyOn(FakeMetaChannelDriver.prototype, 'send');
  await recordRecovery();
  try {
    vi.mocked(app.get(Clock).now).mockReturnValue(new Date(now.getTime() + MINUTE_MS));
    await expect(
      messaging.sendCampaignMessage(f.a, {
        channel: 'messenger',
        connectionId,
        contactId,
        identityId,
        originatedAt: now,
        content: 'Your order is ready.',
        operationKey: randomUUID(),
        category: 'transactional',
      }),
    ).resolves.toEqual({ status: 'failed', errorCode: 'store_inactive' });
    expect(provider).not.toHaveBeenCalled();
  } finally {
    await clearRecovery();
  }
});

it('checks the reply window again at dispatch', async () => {
  const { messageId } = await queuedReply();
  vi.mocked(app.get(Clock).now).mockReturnValue(new Date(now.getTime() + DAY_MS));
  const provider = vi.spyOn(FakeMetaChannelDriver.prototype, 'send');
  await dispatch.sendQueuedMessage(f.a, messageId);
  expect(provider).not.toHaveBeenCalled();
  expect(await f.row('messages', messageId)).toMatchObject({
    status: 'failed',
    error_code: 'window_closed',
  });
});

it('uses the refreshed reply window after waiting for an inbound write', async () => {
  const { connectionId, messageId } = await queuedReply();
  const inboundAt = new Date(now.getTime() + DAY_MS);
  vi.mocked(app.get(Clock).now).mockReturnValue(inboundAt);
  vi.spyOn(FakeMetaChannelDriver.prototype, 'send').mockResolvedValue({
    externalMessageId: `fake-${messageId}`,
  });
  const { pool } = f.connection;
  const blocker = await pool.connect();
  try {
    await blocker.query('begin');
    const {
      rows: [connection],
    } = await blocker.query<{ contact_id: string; pid: number }>(
      `select contact_id, pg_backend_pid() as pid from conversations
       where store_id = $1 and channel_connection_id = $2`,
      [f.a, connectionId],
    );
    await blocker.query('select id from contacts where store_id = $1 and id = $2 for update', [
      f.a,
      connection!.contact_id,
    ]);
    await Promise.all([
      dispatch.sendQueuedMessage(f.a, messageId),
      (async () => {
        await vi.waitFor(async () => {
          const {
            rows: [lock],
          } = await pool.query<{ blocked: boolean }>(
            'select exists(select 1 from pg_stat_activity where $1 = any(pg_blocking_pids(pid))) as blocked',
            [connection!.pid],
          );
          expect(lock?.blocked).toBe(true);
        });
        await blocker.query(
          `update conversations set last_inbound_at = $1, window_expires_at = $2
           where store_id = $3 and channel_connection_id = $4`,
          [inboundAt, new Date(inboundAt.getTime() + DAY_MS), f.a, connectionId],
        );
        await blocker.query('commit');
      })(),
    ]);
  } finally {
    await blocker.query('rollback');
    blocker.release();
  }
  expect(await f.row('messages', messageId)).toMatchObject({ status: 'sent' });
});

it('uses the human-agent tag for a staff reply after the standard window', async () => {
  const { messageId } = await queuedReply({ kind: 'user', userId: f.userA });
  vi.mocked(app.get(Clock).now).mockReturnValue(new Date(now.getTime() + 2 * DAY_MS));
  const provider = vi.spyOn(FakeMetaChannelDriver.prototype, 'send').mockResolvedValue({
    externalMessageId: `fake-${messageId}`,
  });
  await dispatch.sendQueuedMessage(f.a, messageId);
  expect(provider.mock.calls[0]?.[1].humanAgent).toBe(true);
  expect(await f.row('messages', messageId)).toMatchObject({ status: 'sent' });
});

it('fails an older outbound row without its chosen recipient', async () => {
  const { messageId } = await queuedReply();
  await f.connection.pool.query('update messages set recipient_identity_id = null where id = $1', [
    messageId,
  ]);
  const provider = vi.spyOn(FakeMetaChannelDriver.prototype, 'send');
  await dispatch.sendQueuedMessage(f.a, messageId);
  await dispatch.sendQueuedMessage(f.a, messageId);
  expect(provider).not.toHaveBeenCalled();
  expect(await f.row('messages', messageId)).toMatchObject({
    status: 'failed',
    error_code: 'send_intent_missing',
  });
});

it('refuses an identity from another conversation in the same store', async () => {
  const { messageId } = await queuedReply();
  const other = await queuedReply();
  const recipient = await f.row('messages', other.messageId);
  await f.connection.pool.query('update messages set recipient_identity_id = $1 where id = $2', [
    recipient.recipient_identity_id,
    messageId,
  ]);
  const provider = vi.spyOn(FakeMetaChannelDriver.prototype, 'send');
  await dispatch.sendQueuedMessage(f.a, messageId);
  expect(await f.row('messages', messageId)).toMatchObject({
    status: 'failed',
    error_code: 'no_address',
  });
  expect(provider).not.toHaveBeenCalled();
});

it('refuses queued inbox replies when Chats is disabled and sends core transactional messages', async () => {
  const reply = await queuedReply();
  const transactional = await queuedReply({ kind: 'system' }, 'transactional');
  const provider = vi.spyOn(FakeMetaChannelDriver.prototype, 'send').mockResolvedValue({
    externalMessageId: 'meta-test-transactional',
  });
  await chatsEnabled(false);
  try {
    await dispatch.sendQueuedMessage(f.a, reply.messageId);
    await dispatch.sendQueuedMessage(f.a, transactional.messageId);
    expect(provider).toHaveBeenCalledTimes(1);
    expect(await f.row('messages', reply.messageId)).toMatchObject({
      status: 'failed',
      error_code: 'chats_disabled',
    });
    expect(await f.row('messages', transactional.messageId)).toMatchObject({ status: 'sent' });
  } finally {
    await chatsEnabled(true);
  }
});

it('fails queued replies and transactional messages when the store is suspended', async () => {
  const reply = await queuedReply();
  const transactional = await queuedReply({ kind: 'system' }, 'transactional');
  const provider = vi.spyOn(FakeMetaChannelDriver.prototype, 'send');
  await f.connection.pool.query("update stores set status='suspended' where id=$1", [f.a]);
  try {
    for (const { messageId } of [reply, transactional]) {
      await dispatch.sendQueuedMessage(f.a, messageId);
      expect(await f.row('messages', messageId)).toMatchObject({
        status: 'failed',
        error_code: 'store_inactive',
      });
    }
    expect(provider).not.toHaveBeenCalled();
  } finally {
    await f.connection.pool.query("update stores set status='active' where id=$1", [f.a]);
  }
});

it('refuses an older marketing intent without making a provider attempt', async () => {
  const { messageId } = await queuedReply();
  await f.connection.pool.query("update messages set send_category = 'marketing' where id = $1", [
    messageId,
  ]);
  const provider = vi.spyOn(FakeMetaChannelDriver.prototype, 'send');
  await dispatch.sendQueuedMessage(f.a, messageId);
  expect(await f.row('messages', messageId)).toMatchObject({
    status: 'failed',
    error_code: 'send_category_unsupported',
  });
  expect(provider).not.toHaveBeenCalled();
});
