import 'reflect-metadata';
import { AsyncResource } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';

import { Module, type INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';

import type { StoreAccess } from '@dakly/contracts/team';
import { createDatabase } from '@dakly/db/client';

import { ContactsService } from '../contacts/contacts.service';
import { Clock } from '../platform/clock';
import { DatabaseModule } from '../platform/database/database.module';
import { StoreTransaction } from '../platform/database/store-transaction';
import { DAY_MS, MINUTE_MS } from '../platform/time';
import { InboundMessagingRepository } from './inbound-messaging.repository';
import { InboundRemovalService } from './inbound-removal.service';
import { InboxModule } from './inbox.module';
import { InboxService } from './inbox.service';
import { MessagingModule } from './messaging.module';
import { MessagingService } from './messaging.service';

class TestModule {}
Module({ imports: [DatabaseModule, InboxModule, MessagingModule] })(TestModule);

const admin = createDatabase(process.env.DATABASE_ADMIN_URL!);
const fixtures: string[] = [];
const sentAt = new Date('2026-11-19T03:00:00Z');
let app: INestApplicationContext;

beforeAll(async () => {
  app = await NestFactory.createApplicationContext(TestModule, { logger: false });
});

afterAll(async () => {
  try {
    await app?.close();
    for (const table of [
      'outbox_events',
      'consents',
      'audit_log',
      'messages',
      'conversations',
      'contact_identities',
      'contacts',
      'channel_connections',
    ])
      await admin.pool.query(`delete from ${table} where store_id = any($1::uuid[])`, [fixtures]);
    await admin.pool.query('delete from stores where id = any($1::uuid[])', [fixtures]);
  } finally {
    await admin.pool.end();
  }
});

async function store(extensions: string[] = []) {
  const storeId = randomUUID();
  await admin.pool.query('insert into stores (id, name, extensions) values ($1, $2, $3)', [
    storeId,
    'Inbound test',
    extensions,
  ]);
  fixtures.push(storeId);
  return storeId;
}

async function connection(storeId: string, kind = 'facebook_page') {
  const id = randomUUID();
  await admin.pool.query(
    `insert into channel_connections (id, store_id, kind, external_account_id, display_name, connected_at)
    values ($1, $2, $3, $4, 'Inbound test', $5)`,
    [id, storeId, kind, id, new Date(sentAt.getTime() - 2 * MINUTE_MS)],
  );
  return id;
}

function inbound(
  externalAccountId: string,
  externalMessageId: string,
  content = 'দাম কত?',
  kind: 'facebook_page' | 'whatsapp' | 'instagram' = 'facebook_page',
) {
  return {
    kind,
    externalAccountId,
    externalMessageId,
    externalSenderId: 'sender-test',
    content,
    attachments: [],
    sentAt,
    receivedAt: sentAt,
  };
}

async function workflowSend(storeId: string, account: string, providerMessageId: string) {
  const service = app.get(MessagingService);
  expect(await service.receiveInboundMessage(storeId, inbound(account, 'opens-chat'))).toBe(
    'stored',
  );
  const { rows } = await admin.pool.query<{ id: string; contact_id: string }>(
    'select id, contact_id from conversations where store_id = $1 and channel_connection_id = $2',
    [storeId, account],
  );
  expect(rows).toHaveLength(1);
  const conversation = rows[0]!;
  await recordWorkflowSend(
    storeId,
    conversation.id,
    providerMessageId,
    new Date(sentAt.getTime() + 10_000),
  );
  return conversation;
}

async function recordWorkflowSend(
  storeId: string,
  conversationId: string,
  providerMessageId: string,
  at: Date,
) {
  await admin.pool.query(
    `insert into messages (id, store_id, conversation_id, direction, author_type, kind, status,
      external_id, sent_at, created_at) values ($1, $2, $3, 'out', 'system', 'text', 'sent', $4, $5, $5)`,
    [randomUUID(), storeId, conversationId, providerMessageId, at],
  );
}

it('finds a customer reply strictly after the exact workflow send', async () => {
  const storeId = await store();
  const account = await connection(storeId);
  const outboundId = 'workflow-provider-send';
  const { id } = await workflowSend(storeId, account, outboundId);
  const service = app.get(MessagingService);
  const later = new Date(sentAt.getTime() + MINUTE_MS);
  const hasReply = (providerId: string) =>
    service.hasInboundReplyAfterOutbound(storeId, id, providerId);

  expect(await service.receivePostback(storeId, tap(account))).toBe('stored');
  for (const [messageId, offset] of [
    ['older-delayed-reply', 5_000],
    ['same-time-reply', 10_000],
  ] as const) {
    expect(
      await service.receiveInboundMessage(storeId, {
        ...inbound(account, messageId),
        sentAt: new Date(sentAt.getTime() + offset),
        receivedAt: later,
      }),
    ).toBe('stored');
  }
  expect(await hasReply(outboundId)).toBe(false);
  expect(
    await service.receiveInboundMessage(storeId, {
      ...inbound(account, 'later-reply'),
      sentAt: later,
      receivedAt: later,
    }),
  ).toBe('stored');
  const newerOutboundId = 'newer-workflow-send';
  await recordWorkflowSend(storeId, id, newerOutboundId, new Date(later.getTime() + MINUTE_MS));
  expect(await hasReply(outboundId)).toBe(true);
  expect(await hasReply(newerOutboundId)).toBe(false);
  expect(await hasReply('missing-provider-id')).toBe(false);
  expect(await hasReply('older-delayed-reply')).toBe(false);

  const { rows: replies } = await admin.pool.query<{ id: string }>(
    `select id from messages where store_id = $1 and conversation_id = $2
      and external_id in ('older-delayed-reply', 'later-reply') order by sent_at`,
    [storeId, id],
  );
  expect(replies).toHaveLength(2);
  expect(await service.hasInboundReplyAfterOutbound(storeId, id, outboundId, replies[0]!.id)).toBe(
    false,
  );
  expect(await service.hasInboundReplyAfterOutbound(storeId, id, outboundId, replies[1]!.id)).toBe(
    true,
  );
});

it('keeps a workflow reply in the sent conversation when the buyer also writes to another Page', async () => {
  const storeId = await store();
  const account = await connection(storeId);
  const otherPage = await connection(storeId);
  const outboundId = 'workflow-provider-send';
  const conversation = await workflowSend(storeId, account, outboundId);
  const service = app.get(MessagingService);
  await admin.pool.query(
    `insert into contact_identities (id, store_id, contact_id, channel_connection_id, channel, external_id)
      values ($1, $2, $3, $4, 'messenger', 'sender-test')`,
    [randomUUID(), storeId, conversation.contact_id, otherPage],
  );
  const later = new Date(sentAt.getTime() + MINUTE_MS);
  expect(
    await service.receiveInboundMessage(storeId, {
      ...inbound(otherPage, 'other-page-reply'),
      sentAt: later,
      receivedAt: later,
    }),
  ).toBe('stored');
  expect(
    await service.receiveInboundMessage(storeId, {
      ...inbound(account, 'other-buyer-reply'),
      externalSenderId: 'other-buyer',
      sentAt: later,
      receivedAt: later,
    }),
  ).toBe('stored');
  const { rows } = await admin.pool.query<{ id: string; contact_id: string }>(
    'select id, contact_id from conversations where store_id = $1 and channel_connection_id = $2',
    [storeId, otherPage],
  );
  expect(rows).toEqual([{ id: expect.any(String), contact_id: conversation.contact_id }]);
  expect(await service.hasInboundReplyAfterOutbound(storeId, conversation.id, outboundId)).toBe(
    false,
  );
  expect(await service.hasInboundReplyAfterOutbound(storeId, rows[0]!.id, outboundId)).toBe(false);
  await recordWorkflowSend(storeId, rows[0]!.id, outboundId, sentAt);
  expect(await service.hasInboundReplyAfterOutbound(storeId, rows[0]!.id, outboundId)).toBe(true);
  expect(await service.hasInboundReplyAfterOutbound(storeId, conversation.id, outboundId)).toBe(
    false,
  );
});

it('does not read a sent conversation or its reply from another store', async () => {
  const storeId = await store();
  const otherStore = await store();
  const account = await connection(storeId);
  const outboundId = 'workflow-provider-send';
  const { id } = await workflowSend(storeId, account, outboundId);
  const service = app.get(MessagingService);
  const later = new Date(sentAt.getTime() + MINUTE_MS);
  expect(
    await service.receiveInboundMessage(storeId, {
      ...inbound(account, 'later-reply'),
      sentAt: later,
      receivedAt: later,
    }),
  ).toBe('stored');
  expect(await service.hasInboundReplyAfterOutbound(otherStore, id, outboundId)).toBe(false);
  expect(await service.hasInboundReplyAfterOutbound(storeId, id, outboundId)).toBe(true);
});

it('finds a historical reply only after the exact workflow operation for that contact', async () => {
  const storeId = await store();
  const foreignStore = await store();
  const account = await connection(storeId);
  const otherPage = await connection(storeId);
  const service = app.get(MessagingService);
  expect(await service.receiveInboundMessage(storeId, inbound(account, 'opened'))).toBe('stored');
  const {
    rows: [identity],
  } = await admin.pool.query<{ id: string; contact_id: string }>(
    'select id, contact_id from contact_identities where store_id = $1 and channel_connection_id = $2',
    [storeId, account],
  );
  const contactId = identity!.contact_id;
  const runId = randomUUID();
  const operationKey = `run:${runId}:send`;
  const queuedOperationKey = `run:${runId}:queued`;
  const send = {
    channel: 'messenger',
    connectionId: account,
    contactId,
    identityId: identity!.id,
    category: 'staff_reply',
    content: 'দাম ৭০০ টাকা।',
    operationKey,
    actor: { kind: 'system' },
  } as const;
  const { messageId } = await service.queueChannelMessage(storeId, send);
  await service.queueChannelMessage(storeId, { ...send, operationKey: queuedOperationKey });
  await admin.pool.query(
    "update messages set status = 'sent', external_id = $2, sent_at = $3 where id = $1",
    [messageId, 'historical-outbound', new Date(sentAt.getTime() + 10_000)],
  );
  await admin.pool.query(
    `insert into contact_identities (id, store_id, contact_id, channel_connection_id, channel, external_id)
      values ($1, $2, $3, $4, 'messenger', 'sender-test')`,
    [randomUUID(), storeId, contactId, otherPage],
  );
  const replyAt = new Date(sentAt.getTime() + MINUTE_MS);
  expect(
    await service.receiveInboundMessage(storeId, {
      ...inbound(otherPage, 'other-page'),
      sentAt: replyAt,
      receivedAt: replyAt,
    }),
  ).toBe('stored');
  expect(await service.hasInboundReplyAfterOperation(storeId, contactId, operationKey)).toBe(false);

  expect(
    await service.receiveInboundMessage(storeId, {
      ...inbound(account, 'same-conversation'),
      sentAt: replyAt,
      receivedAt: replyAt,
    }),
  ).toBe('stored');
  expect(await service.hasInboundReplyAfterOperation(storeId, contactId, operationKey)).toBe(true);
  expect(await service.hasInboundReplyAfterOperation(storeId, contactId, queuedOperationKey)).toBe(
    false,
  );
  expect(await service.hasInboundReplyAfterOperation(storeId, randomUUID(), operationKey)).toBe(
    false,
  );
  expect(await service.hasInboundReplyAfterOperation(foreignStore, contactId, operationKey)).toBe(
    false,
  );
});

it('reads later customer messages only in the exact workflow trigger chat', async () => {
  const storeId = await store();
  const foreignStore = await store();
  const account = await connection(storeId);
  const otherPage = await connection(storeId);
  const { id, contact_id: contactId } = await workflowSend(storeId, account, 'staff-send');
  const service = app.get(MessagingService);
  const triggerTime = new Date(sentAt.getTime() + 20_000);
  const later = new Date(sentAt.getTime() + MINUTE_MS);
  const receive = (page: string, externalId: string, time: Date) =>
    service.receiveInboundMessage(storeId, {
      ...inbound(page, externalId),
      sentAt: time,
      receivedAt: later,
    });

  expect(await receive(account, 'earlier-delivered-newer-sent', later)).toBe('stored');
  expect(await receive(account, 'trigger', triggerTime)).toBe('stored');
  const { rows } = await admin.pool.query<{ id: string; external_id: string }>(
    "select id, external_id from messages where conversation_id = $1 and external_id in ('trigger', 'staff-send')",
    [id],
  );
  const triggerId = rows.find((row) => row.external_id === 'trigger')!.id;
  const outboundId = rows.find((row) => row.external_id === 'staff-send')!.id;
  await admin.pool.query(
    `update messages set created_at = (select created_at from messages where id = $2) - interval '1 millisecond'
     where conversation_id = $1 and external_id = 'earlier-delivered-newer-sent'`,
    [id, triggerId],
  );
  await admin.pool.query(
    `insert into contact_identities (id, store_id, contact_id, channel_connection_id, channel, external_id)
      values ($1, $2, $3, $4, 'messenger', 'sender-test')`,
    [randomUUID(), storeId, contactId, otherPage],
  );
  expect(await receive(account, 'delayed-old-message', sentAt)).toBe('stored');
  expect(await receive(account, 'same-time-message', triggerTime)).toBe('stored');
  expect(await receive(otherPage, 'other-page-message', later)).toBe('stored');
  await recordWorkflowSend(storeId, id, 'later-staff-message', later);
  expect(await service.hasInboundReplyAfterTrigger(storeId, contactId, triggerId)).toBe(false);

  expect(await receive(account, 'same-chat-reply', later)).toBe('stored');
  expect(await service.hasInboundReplyAfterTrigger(storeId, contactId, triggerId)).toBe(true);
  expect(await service.hasInboundReplyAfterTrigger(storeId, contactId, outboundId)).toBe(false);
  expect(await service.hasInboundReplyAfterTrigger(storeId, contactId, 'missing')).toBe(false);
  expect(await service.hasInboundReplyAfterTrigger(storeId, contactId, randomUUID())).toBe(false);
  expect(await service.hasInboundReplyAfterTrigger(storeId, randomUUID(), triggerId)).toBe(false);
  expect(await service.hasInboundReplyAfterTrigger(foreignStore, contactId, triggerId)).toBe(false);
});

it('stores a duplicate only once and makes one contact and conversation for concurrent arrivals with Chats off', async () => {
  const storeId = await store();
  const otherStore = await store();
  const connectionId = await connection(storeId);
  const service = app.get(MessagingService);
  const first = inbound(connectionId, 'first');
  expect(await service.receiveInboundMessage(otherStore, first)).toBe('unknown_account');
  const results = await Promise.all([
    service.receiveInboundMessage(storeId, first),
    service.receiveInboundMessage(storeId, first),
    service.receiveInboundMessage(storeId, inbound(connectionId, 'second')),
  ]);
  expect(results.sort()).toEqual(['duplicate', 'stored', 'stored']);
  const conversations = await admin.pool.query(
    'select id, unread_count from conversations where store_id = $1',
    [storeId],
  );
  expect(conversations.rows).toEqual([{ id: expect.any(String), unread_count: 2 }]);
  for (const table of ['contacts', 'contact_identities']) {
    const rows = await admin.pool.query(`select id from ${table} where store_id = $1`, [storeId]);
    expect(rows.rows).toHaveLength(1);
  }
  const events = await admin.pool.query(
    'select type from outbox_events where store_id = $1 order by type',
    [storeId],
  );
  expect(events.rows.map(({ type }) => type)).toEqual([
    'contact.created',
    'conversation.started',
    'message.received',
    'message.received',
  ]);
});

it.each([
  ['facebook_page', 'messenger'],
  ['instagram', 'instagram'],
] as const)(
  'publishes an exact %s reply parent with its resolved identity',
  async (kind, channel) => {
    const storeId = await store();
    const connectionId = await connection(storeId, kind);
    const service = app.get(MessagingService);
    const quoted = {
      ...inbound(connectionId, 'quoted', 'এইটার দাম কত?', kind),
      replyToExternalMessageId: 'm_original-private-reply',
    };
    const transaction = app.get(StoreTransaction);
    const recordQuote = vi.fn(async () => {
      expect(transaction.isOpen()).toBe(true);
    });
    expect(await service.receiveInboundMessage(storeId, quoted, recordQuote)).toBe('stored');
    expect(await service.receiveInboundMessage(storeId, quoted, recordQuote)).toBe('duplicate');
    expect(
      await service.receiveInboundMessage(
        storeId,
        inbound(connectionId, 'ordinary', 'ধন্যবাদ', kind),
        recordQuote,
      ),
    ).toBe('stored');

    const { rows } = await admin.pool.query(
      `select m.external_id, m.sender_identity_id, m.conversation_id, m.id, c.contact_id, e.payload
       from outbox_events e
       join messages m on m.store_id = e.store_id and m.id::text = e.payload->>'messageId'
       join conversations c on c.store_id = m.store_id and c.id = m.conversation_id
      where e.store_id = $1 and e.type = 'message.received'
      order by m.external_id desc`,
      [storeId],
    );
    expect(rows.map(({ external_id }) => external_id)).toEqual(['quoted', 'ordinary']);
    const [reply, ordinary] = rows;
    expect(reply.payload).toEqual({
      messageId: reply.id,
      conversationId: reply.conversation_id,
      contactId: reply.contact_id,
      channel,
      replyToExternalMessageId: quoted.replyToExternalMessageId,
      connectionId,
      identityId: reply.sender_identity_id,
    });
    expect(recordQuote).toHaveBeenCalledTimes(1);
    expect(recordQuote).toHaveBeenCalledWith({
      messageId: reply.id,
      conversationId: reply.conversation_id,
      contactId: reply.contact_id,
      replyToExternalMessageId: quoted.replyToExternalMessageId,
      connectionId,
      identityId: reply.sender_identity_id,
    });
    expect(ordinary.payload).toEqual({
      messageId: ordinary.id,
      conversationId: ordinary.conversation_id,
      contactId: ordinary.contact_id,
      channel,
    });
  },
);

it('rolls back an inbound quote if the synchronous record fails', async () => {
  const storeId = await store();
  const connectionId = await connection(storeId, 'instagram');
  const service = app.get(MessagingService);
  const quoted = {
    ...inbound(connectionId, 'retry-quote', 'এইটার দাম কত?', 'instagram'),
    replyToExternalMessageId: 'm_original-private-reply',
  };
  const recordQuote = vi.fn(async () => {
    throw new Error('Quote record unavailable');
  });

  await expect(service.receiveInboundMessage(storeId, quoted, recordQuote)).rejects.toThrow(
    'Quote record unavailable',
  );
  const { rows } = await admin.pool.query(
    "select id from messages where store_id = $1 and external_id = 'retry-quote'",
    [storeId],
  );
  expect(rows).toEqual([]);
  expect(await service.receiveInboundMessage(storeId, quoted, async () => undefined)).toBe(
    'stored',
  );
});

it('invalidates an in-flight memory version once for a delayed earlier message', async () => {
  const storeId = await store(['chats']);
  const account = await connection(storeId);
  const service = app.get(MessagingService);
  expect(await service.receiveInboundMessage(storeId, inbound(account, 'memory-newer'))).toBe(
    'stored',
  );
  const older = {
    ...inbound(account, 'memory-delayed'),
    sentAt: new Date(sentAt.getTime() - MINUTE_MS / 2),
  };
  expect(await service.receiveInboundMessage(storeId, older)).toBe('stored');
  expect(await service.receiveInboundMessage(storeId, older)).toBe('duplicate');
  const { rows } = await admin.pool.query(
    'select memory_version from conversations where store_id = $1',
    [storeId],
  );
  expect(rows).toEqual([{ memory_version: 1 }]);
});

it('queues an outbound reply once per store and operation key with Chats off', async () => {
  const storeId = await store();
  const account = await connection(storeId);
  const messaging = app.get(MessagingService);
  await messaging.receiveInboundMessage(storeId, inbound(account, 'before-reply'));
  const {
    rows: [identity],
  } = await admin.pool.query<{ id: string; contact_id: string }>(
    'select id, contact_id from contact_identities where store_id = $1',
    [storeId],
  );
  const aiRunId = randomUUID();
  const input = {
    channel: 'messenger',
    contactId: identity!.contact_id,
    connectionId: account,
    identityId: identity!.id,
    category: 'staff_reply',
    content: 'জি, পণ্যটি আছে।',
    operationKey: 'reply-to-first-message',
    actor: { kind: 'ai', aiRunId },
  } as const;
  const results = await Promise.all([
    messaging.queueChannelMessage(storeId, input),
    messaging.queueChannelMessage(storeId, input),
  ]);
  const { rows } = await admin.pool.query(
    "select id, body, status, ai_run_id from messages where store_id = $1 and direction = 'out'",
    [storeId],
  );
  expect(rows).toEqual([
    { id: expect.any(String), body: input.content, status: 'queued', ai_run_id: aiRunId },
  ]);
  expect(results).toEqual([{ messageId: rows[0]?.id }, { messageId: rows[0]?.id }]);
  const events = await admin.pool.query(
    "select payload from outbox_events where store_id = $1 and type = 'message.send_requested'",
    [storeId],
  );
  expect(events.rows).toEqual([{ payload: { messageId: rows[0]?.id } }]);
  await expect(
    messaging.queueChannelMessage(storeId, { ...input, content: 'A different reply' }),
  ).rejects.toMatchObject({ code: 'MESSAGE_OPERATION_CONFLICT' });
  await expect(
    messaging.queueChannelMessage(storeId, {
      ...input,
      actor: { kind: 'ai', aiRunId: randomUUID() },
    }),
  ).rejects.toMatchObject({ code: 'MESSAGE_OPERATION_CONFLICT' });
});

it.each(['done', 'later'])('reopens a %s conversation only for a new message', async (status) => {
  const storeId = await store();
  const connectionId = await connection(storeId);
  const service = app.get(MessagingService);
  const first = {
    ...inbound(connectionId, 'before-close'),
    sentAt: new Date(sentAt.getTime() + 10_000),
  };
  await expect(service.receiveInboundMessage(storeId, first)).resolves.toBe('stored');
  await admin.pool.query(
    'update conversations set status = $1, responder = $2, version = 3 where store_id = $3',
    [status, 'human', storeId],
  );
  await expect(service.receiveInboundMessage(storeId, first)).resolves.toBe('duplicate');
  const state = () =>
    admin.pool.query('select status, responder, version from conversations where store_id = $1', [
      storeId,
    ]);
  expect((await state()).rows).toEqual([{ status, responder: 'human', version: 3 }]);
  await expect(
    service.receiveInboundMessage(storeId, inbound(connectionId, 'delayed-before-close')),
  ).resolves.toBe('stored');
  expect((await state()).rows).toEqual([{ status, responder: 'human', version: 3 }]);
  await expect(
    service.receiveInboundMessage(storeId, {
      ...inbound(connectionId, 'after-close'),
      sentAt: new Date(sentAt.getTime() + 20_000),
    }),
  ).resolves.toBe('stored');
  expect((await state()).rows).toEqual([{ status: 'open', responder: 'human', version: 4 }]);
});

it('reopens a conversation when its timer fires while the inbound message is being saved', async () => {
  const storeId = await store();
  const connectionId = await connection(storeId);
  const service = app.get(MessagingService);
  await service.receiveInboundMessage(storeId, inbound(connectionId, 'before-takeover'));
  await admin.pool.query("update stores set extensions = array['chats'] where id = $1", [storeId]);
  const {
    rows: [conversation],
  } = await admin.pool.query<{ id: string }>(
    `update conversations set status = 'done', responder = 'human', ai_resumes_at = $2
     where store_id = $1 returning id`,
    [storeId, sentAt],
  );
  const inbox = app.get(InboxService);
  const repository = app.get(InboundMessagingRepository);
  const insert = repository.insertMessage.bind(repository);
  const returnInSeparateTransaction = AsyncResource.bind(() =>
    inbox.returnDue(storeId, conversation!.id, { kind: 'system' }),
  );
  const intercept = vi
    .spyOn(repository, 'insertMessage')
    .mockImplementationOnce(async (...args) => {
      await returnInSeparateTransaction();
      return insert(...args);
    });
  try {
    await expect(
      service.receiveInboundMessage(storeId, {
        ...inbound(connectionId, 'after-takeover'),
        sentAt: new Date(sentAt.getTime() + MINUTE_MS),
      }),
    ).resolves.toBe('stored');
  } finally {
    intercept.mockRestore();
  }
  const { rows } = await admin.pool.query(
    'select status, responder, ai_resumes_at from conversations where store_id = $1',
    [storeId],
  );
  expect(rows).toEqual([{ status: 'open', responder: 'ai', ai_resumes_at: null }]);
});

it('counts the inbox folders for one shop and shows the contact name in the list', async () => {
  const storeId = await store();
  const otherStore = await store();
  const connectionId = await connection(storeId);
  const service = app.get(MessagingService);
  await service.receiveInboundMessage(storeId, inbound(connectionId, 'one'));
  await service.receiveInboundMessage(storeId, {
    ...inbound(connectionId, 'two'),
    externalSenderId: 'sender-two',
  });
  await service.receiveInboundMessage(storeId, {
    ...inbound(connectionId, 'three'),
    externalSenderId: 'sender-three',
  });
  await admin.pool.query("update stores set extensions = array['chats'] where id = any($1)", [
    [storeId, otherStore],
  ]);
  await admin.pool.query(
    `update conversations set status = case id when (select id from conversations where store_id = $1 order by id limit 1) then 'needs_you' else status end
     where store_id = $1`,
    [storeId],
  );
  await admin.pool.query(
    `update conversations set status = 'later', responder = 'human'
     where id = (select id from conversations where store_id = $1 and status = 'open' order by id limit 1)`,
    [storeId],
  );
  const inbox = app.get(InboxService);
  const actor = { kind: 'user', userId: randomUUID() } as const;
  expect(await inbox.counts(storeId, actor)).toEqual({
    all: 2,
    mine: 0,
    unassigned: 2,
    unreplied: 2,
    ai_handling: 2,
    order_request: 0,
    not_customers: 0,
    spam: 0,
    unread: 2,
    needsYou: 1,
    snoozed: 1,
    resolved: 0,
  });
  expect((await inbox.counts(otherStore, actor)).all).toBe(0);
  await admin.pool.query("update contacts set name = 'Sadia Islam' where store_id = $1", [storeId]);
  const { items } = await inbox.list(
    storeId,
    { limit: 10, sort: 'recent' },
    { seeFullPhone: true } as StoreAccess,
    { kind: 'user', userId: randomUUID() },
  );
  expect(items.map((item) => item.contactName)).toEqual(Array(3).fill('Sadia Islam'));
});

it('preserves two Page identities for one contact and keeps the newest inbound window', async () => {
  const storeId = await store();
  const [firstPage, secondPage] = await Promise.all([connection(storeId), connection(storeId)]);
  const service = app.get(MessagingService);
  const newest = new Date(sentAt.getTime() + MINUTE_MS);
  await service.receiveInboundMessage(storeId, {
    ...inbound(firstPage, 'same', 'newest'),
    sentAt: newest,
  });
  const [firstIdentity] = (
    await admin.pool.query<{ id: string; contact_id: string }>(
      'select id, contact_id from contact_identities where store_id = $1 and channel_connection_id = $2',
      [storeId, firstPage],
    )
  ).rows;
  const secondIdentityId = randomUUID();
  await admin.pool.query(
    `insert into contact_identities (id, store_id, contact_id, channel_connection_id, channel, external_id)
     values ($1, $2, $3, $4, 'messenger', 'sender-test')`,
    [secondIdentityId, storeId, firstIdentity?.contact_id, secondPage],
  );
  const outboundAt = new Date(newest.getTime() + MINUTE_MS);
  await admin.pool.query(
    "update conversations set last_outbound_at = $1, last_message_at = $1, last_message_preview = 'A staff reply' where store_id = $2 and channel_connection_id = $3",
    [outboundAt, storeId, firstPage],
  );
  await service.receiveInboundMessage(storeId, inbound(firstPage, 'old', 'old'));
  expect(await service.receiveInboundMessage(storeId, inbound(secondPage, 'same'))).toBe('stored');
  const { rows } = await admin.pool.query(
    `select contact_id, channel_connection_id, last_inbound_at, window_expires_at, last_message_preview
    from conversations where store_id = $1`,
    [storeId],
  );
  expect(rows).toHaveLength(2);
  expect(rows).toContainEqual({
    contact_id: firstIdentity?.contact_id,
    channel_connection_id: firstPage,
    last_inbound_at: newest,
    window_expires_at: new Date(newest.getTime() + DAY_MS),
    last_message_preview: 'A staff reply',
  });
  expect(rows.map(({ contact_id }) => contact_id)).toEqual([
    firstIdentity?.contact_id,
    firstIdentity?.contact_id,
  ]);
  const identities = await admin.pool.query(
    'select channel_connection_id from contact_identities where store_id = $1',
    [storeId],
  );
  expect(identities.rows.map(({ channel_connection_id }) => channel_connection_id).sort()).toEqual(
    [firstPage, secondPage].sort(),
  );
  const inboundMessages = await admin.pool.query(
    'select body, sender_identity_id from messages where store_id = $1 order by body collate "C"',
    [storeId],
  );
  expect(inboundMessages.rows).toEqual([
    { body: 'newest', sender_identity_id: firstIdentity?.id },
    { body: 'old', sender_identity_id: firstIdentity?.id },
    { body: 'দাম কত?', sender_identity_id: secondIdentityId },
  ]);
});

it('makes a new contact and conversation when a deleted sender writes again', async () => {
  const storeId = await store();
  const account = await connection(storeId);
  const contacts = app.get(ContactsService);
  const messaging = app.get(MessagingService);
  const first = inbound(account, 'before-delete');
  await expect(messaging.receiveInboundMessage(storeId, first)).resolves.toBe('stored');
  const {
    rows: [original],
  } = await admin.pool.query<{ id: string }>('select id from contacts where store_id = $1', [
    storeId,
  ]);
  const {
    rows: [originalIdentity],
  } = await admin.pool.query<{ id: string }>(
    "update contact_identities set profile_name = 'পুরনো নাম' where store_id = $1 returning id",
    [storeId],
  );
  await contacts.remove(storeId, original!.id, { kind: 'system' });
  await expect(messaging.receiveInboundMessage(storeId, first)).resolves.toBe('duplicate');
  const outcomes = await Promise.all([
    messaging.receiveInboundMessage(storeId, inbound(account, 'after-delete-1')),
    messaging.receiveInboundMessage(storeId, inbound(account, 'after-delete-2')),
  ]);
  expect(outcomes).toEqual(['stored', 'stored']);

  const { rows } = await admin.pool.query<{ id: string; deleted_at: Date | null }>(
    'select id, deleted_at from contacts where store_id = $1',
    [storeId],
  );
  expect(rows).toEqual(
    expect.arrayContaining([
      { id: original!.id, deleted_at: expect.any(Date) },
      { id: expect.any(String), deleted_at: null },
    ]),
  );
  expect(rows).toHaveLength(2);
  const active = rows.find(({ deleted_at }) => deleted_at === null)!;
  expect(await contacts.findRecipient(storeId, original!.id)).toBeUndefined();
  expect(await contacts.findRecipient(storeId, active.id)).toMatchObject({ kind: 'chat_only' });
  const { rows: identities } = await admin.pool.query(
    'select id, external_id, profile_name, contact_id from contact_identities where store_id = $1',
    [storeId],
  );
  expect(identities).toHaveLength(2);
  expect(identities).toEqual(
    expect.arrayContaining([
      {
        id: originalIdentity!.id,
        external_id: `deleted:${originalIdentity!.id}`,
        profile_name: null,
        contact_id: original!.id,
      },
      {
        id: expect.any(String),
        external_id: first.externalSenderId,
        profile_name: null,
        contact_id: active.id,
      },
    ]),
  );
  const { rows: conversations } = await admin.pool.query(
    'select contact_id, unread_count from conversations where store_id = $1',
    [storeId],
  );
  expect(conversations).toHaveLength(2);
  expect(conversations).toEqual(
    expect.arrayContaining([
      { contact_id: original!.id, unread_count: 1 },
      { contact_id: active.id, unread_count: 2 },
    ]),
  );
  const replacement = identities.find(({ contact_id }) => contact_id === active.id);
  const stored = await admin.pool.query(
    'select external_id, sender_identity_id from messages where store_id = $1 order by external_id',
    [storeId],
  );
  expect(stored.rows).toEqual([
    { external_id: 'after-delete-1', sender_identity_id: replacement?.id },
    { external_id: 'after-delete-2', sender_identity_id: replacement?.id },
    { external_id: 'before-delete', sender_identity_id: originalIdentity!.id },
  ]);
});

it('claims one identity even for concurrent contact service callers', async () => {
  const storeId = await store();
  const connectionId = await connection(storeId);
  const contacts = app.get(ContactsService);
  const identity = {
    connectionId,
    channel: 'messenger' as const,
    externalId: 'sender-test',
  };
  const ids = await Promise.all([
    contacts.findOrCreateByIdentity(storeId, identity),
    contacts.findOrCreateByIdentity(storeId, identity),
  ]);
  expect(ids[0]).toEqual({ id: expect.any(String), contactId: expect.any(String) });
  expect(ids[1]).toEqual(ids[0]);
  const { rows } = await admin.pool.query(
    'select id, name, kind from contacts where store_id = $1',
    [storeId],
  );
  expect(rows).toEqual([{ id: ids[0].contactId, name: null, kind: 'chat_only' }]);
});

it('saves a WhatsApp sender phone as verified, and suggests a match instead of taking a phone another contact has', async () => {
  const storeId = await store();
  const connectionId = await connection(storeId, 'whatsapp');
  const contacts = app.get(ContactsService);
  const whatsapp = (externalId: string) => ({
    connectionId,
    channel: 'whatsapp' as const,
    externalId,
  });

  const first = await contacts.findOrCreateByIdentity(storeId, whatsapp('8801711111111'));
  const second = await contacts.findOrCreateByIdentity(storeId, whatsapp('8801711111111'));
  const otherNumber = await connection(storeId, 'whatsapp');
  const duplicate = await contacts.findOrCreateByIdentity(storeId, {
    ...whatsapp('8801711111111'),
    connectionId: otherNumber,
  });
  const abroad = await contacts.findOrCreateByIdentity(storeId, whatsapp('14155550123'));

  expect(second).toEqual(first);
  const { rows } = await admin.pool.query(
    'select id, phone, phone_verified_at is not null as verified, kind from contacts where store_id = $1 order by created_at',
    [storeId],
  );
  expect(rows).toEqual([
    { id: first.contactId, phone: '01711111111', verified: true, kind: 'lead' },
    { id: duplicate.contactId, phone: null, verified: false, kind: 'chat_only' },
    { id: abroad.contactId, phone: null, verified: false, kind: 'chat_only' },
  ]);
  const suggestions = await admin.pool.query(
    'select contact_id, matched_contact_id, reason from contact_match_suggestions where store_id = $1',
    [storeId],
  );
  expect(suggestions.rows).toEqual([
    { contact_id: duplicate.contactId, matched_contact_id: first.contactId, reason: 'same_phone' },
  ]);
});

it('does not recreate a deleted contact when an in-flight message is retried', async () => {
  const storeId = await store();
  const account = await connection(storeId);
  const contacts = app.get(ContactsService);
  const messaging = app.get(MessagingService);
  await messaging.receiveInboundMessage(storeId, inbound(account, 'first'));
  const { rows: people } = await admin.pool.query<{ id: string }>(
    'select id from contacts where store_id = $1',
    [storeId],
  );
  const contactId = people[0]!.id;
  const message = inbound(account, 'in-flight');
  const saved = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const original = app.get(StoreTransaction).run(storeId, async () => {
    await expect(messaging.receiveInboundMessage(storeId, message)).resolves.toBe('stored');
    saved.resolve();
    await release.promise;
  });
  let remove: Promise<void> | undefined;
  let retry: ReturnType<MessagingService['receiveInboundMessage']> | undefined;
  try {
    await Promise.race([saved.promise, original]);
    remove = contacts.remove(storeId, contactId, { kind: 'system' });
    await vi.waitFor(async () => {
      const { rows } = await admin.pool.query(
        `select 1 from pg_stat_activity where datname = current_database()
         and wait_event_type = 'Lock' and query like 'update "contacts"%'`,
      );
      expect(rows).toHaveLength(1);
    });
    retry = messaging.receiveInboundMessage(storeId, message);
    await vi.waitFor(async () => {
      const { rows } = await admin.pool.query(
        `select 1 from pg_stat_activity where datname = current_database()
         and wait_event_type = 'Lock'
         and (query like '%from "contact_identities"%' or query like '%pg_advisory_xact_lock%')`,
      );
      expect(rows).toHaveLength(1);
    });
  } finally {
    release.resolve();
    await Promise.allSettled([original, remove, retry]);
  }
  await expect(original).resolves.toBeUndefined();
  await expect(remove).resolves.toBeUndefined();
  await expect(retry).resolves.toBe('duplicate');
  const { rows } = await admin.pool.query(
    'select id, deleted_at from contacts where store_id = $1',
    [storeId],
  );
  expect(rows).toEqual([{ id: contactId, deleted_at: expect.any(Date) }]);
});

async function consentRows(storeId: string) {
  const { rows } = await admin.pool.query(
    'select channel, status, source from consents where store_id = $1 order by captured_at, id',
    [storeId],
  );
  return rows;
}

async function confirmations(storeId: string) {
  const { rows } = await admin.pool.query(
    `select body, send_category, author_type from messages
     where store_id = $1 and direction = 'out'`,
    [storeId],
  );
  return rows;
}

it.each([
  ['facebook_page', 'messenger', ' STOP '],
  ['facebook_page', 'messenger', 'বন্ধ'],
  ['facebook_page', 'messenger', 'Unsubscribe'],
  ['instagram', 'instagram', 'stop'],
  ['instagram', 'instagram', 'আর মেসেজ দিবেন না'],
  ['whatsapp', 'whatsapp', 'STOP'],
  ['whatsapp', 'whatsapp', 'bondho koro'],
] as const)(
  'withdraws consent and confirms once for a %s "%s" message',
  async (kind, channel, keyword) => {
    const storeId = await store();
    const connectionId = await connection(storeId, kind);
    const service = app.get(MessagingService);
    const message = inbound(connectionId, 'stop-message', keyword, kind);
    expect(await service.receiveInboundMessage(storeId, message)).toBe('stored');
    expect(await service.receiveInboundMessage(storeId, message)).toBe('duplicate');
    expect(await consentRows(storeId)).toEqual([
      { channel, status: 'withdrawn', source: 'stop_keyword' },
    ]);
    const sent = await confirmations(storeId);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ send_category: 'transactional', author_type: 'system' });
  },
);

it('answers a Bangla stop in Bangla and an English stop in English', async () => {
  const storeId = await store();
  const connectionId = await connection(storeId);
  const service = app.get(MessagingService);
  await service.receiveInboundMessage(storeId, inbound(connectionId, 'bn', 'বন্ধ'));
  expect((await confirmations(storeId))[0].body).toMatch(/অফার/);
  const other = await store();
  const otherConnection = await connection(other);
  await service.receiveInboundMessage(other, inbound(otherConnection, 'en', 'stop'));
  expect((await confirmations(other))[0].body).toMatch(/offers/);
});

it('does not repeat the confirmation or the history when a withdrawn customer says stop again', async () => {
  const storeId = await store();
  const connectionId = await connection(storeId);
  const service = app.get(MessagingService);
  await service.receiveInboundMessage(storeId, inbound(connectionId, 'first', 'stop'));
  await service.receiveInboundMessage(storeId, inbound(connectionId, 'second', 'STOP'));
  expect(await consentRows(storeId)).toHaveLength(1);
  expect(await confirmations(storeId)).toHaveLength(1);
});

it('does not read a longer sentence with the word stop as an opt-out', async () => {
  const storeId = await store();
  const connectionId = await connection(storeId);
  await app
    .get(MessagingService)
    .receiveInboundMessage(storeId, inbound(connectionId, 'sentence', 'stop the order please'));
  expect(await consentRows(storeId)).toEqual([]);
  expect(await confirmations(storeId)).toEqual([]);
});

it('subscribes a withdrawn customer again on "start" and ignores "start" from anyone else', async () => {
  const storeId = await store();
  const connectionId = await connection(storeId);
  const service = app.get(MessagingService);
  await service.receiveInboundMessage(storeId, inbound(connectionId, 'start-first', 'start'));
  expect(await consentRows(storeId)).toEqual([]);
  await service.receiveInboundMessage(storeId, inbound(connectionId, 'stop', 'stop'));
  await service.receiveInboundMessage(storeId, inbound(connectionId, 'start', 'শুরু করুন'));
  expect(await consentRows(storeId)).toEqual([
    { channel: 'messenger', status: 'withdrawn', source: 'stop_keyword' },
    { channel: 'messenger', status: 'granted', source: 'chat_opt_in' },
  ]);
  expect(await confirmations(storeId)).toHaveLength(2);
});

it('accepts small provider clock skew and ignores an implausibly future delivery', async () => {
  const storeId = await store();
  const connectionId = await connection(storeId);
  const service = app.get(MessagingService);
  const now = app.get(Clock).now().getTime();
  expect(
    await service.receiveInboundMessage(storeId, {
      ...inbound(connectionId, 'minor-clock-offset'),
      sentAt: new Date(now + MINUTE_MS / 2),
      receivedAt: new Date(now),
    }),
  ).toBe('stored');
  expect(
    await service.receiveInboundMessage(storeId, {
      ...inbound(connectionId, 'invalid-time'),
      sentAt: new Date(now + 100 * DAY_MS),
      receivedAt: new Date(now),
    }),
  ).toBe('invalid_timestamp');
});

function tap(externalAccountId: string, externalSenderId = 'sender-test') {
  return {
    kind: 'facebook_page',
    externalAccountId,
    externalSenderId,
    payload: 'order-confirm:v1:abc',
    sentAt: new Date(sentAt.getTime() + MINUTE_MS),
    receivedAt: new Date(sentAt.getTime() + MINUTE_MS),
  } as const;
}

it('turns a button tap from a known customer into one event and stores no message', async () => {
  const storeId = await store();
  const connectionId = await connection(storeId);
  const service = app.get(MessagingService);
  await service.receiveInboundMessage(storeId, inbound(connectionId, 'first'));
  const before = await admin.pool.query(
    'select id, unread_count from conversations where store_id = $1',
    [storeId],
  );
  expect(await service.receivePostback(storeId, tap(connectionId))).toBe('stored');
  const events = await admin.pool.query(
    "select payload from outbox_events where store_id = $1 and type = 'message.postback_received'",
    [storeId],
  );
  expect(events.rows).toEqual([
    {
      payload: {
        conversationId: before.rows[0].id,
        contactId: expect.any(String),
        channel: 'messenger',
        postback: 'order-confirm:v1:abc',
      },
    },
  ]);
  const after = await admin.pool.query(
    'select id, unread_count from conversations where store_id = $1',
    [storeId],
  );
  expect(after.rows).toEqual([{ id: before.rows[0].id, unread_count: 1 }]);
  const messages = await admin.pool.query(
    'select count(*)::int as count from messages where store_id = $1',
    [storeId],
  );
  expect(messages.rows[0].count).toBe(1);
});

it('keeps a workflow tap key stable when Meta sends the same tap again', async () => {
  const storeId = await store();
  const connectionId = await connection(storeId);
  const service = app.get(MessagingService);
  await service.receiveInboundMessage(storeId, inbound(connectionId, 'first'));
  const pressed = { ...tap(connectionId), payload: `workflow:${randomUUID()}:confirm` };
  await service.receivePostback(storeId, pressed);
  await service.receivePostback(storeId, pressed);
  const { rows } = await admin.pool.query<{ payload: { identityId: string; tapKey: string } }>(
    "select payload from outbox_events where store_id=$1 and type='message.postback_received'",
    [storeId],
  );
  expect(rows).toHaveLength(2);
  expect(rows[0]?.payload).toMatchObject({
    identityId: expect.any(String),
    tapKey: expect.stringMatching(/^[a-f0-9]{64}$/u),
  });
  expect(rows[1]).toEqual(rows[0]);
});

it('ignores a tap from someone with no chat, another store and a delivery before connecting', async () => {
  const storeId = await store();
  const otherStore = await store();
  const connectionId = await connection(storeId);
  const service = app.get(MessagingService);
  expect(await service.receivePostback(storeId, tap(connectionId, 'stranger'))).toBe(
    'unknown_contact',
  );
  expect(await service.receivePostback(otherStore, tap(connectionId))).toBe('unknown_account');
  expect(
    await service.receivePostback(storeId, {
      ...tap(connectionId),
      sentAt: new Date(sentAt.getTime() - 10 * MINUTE_MS),
    }),
  ).toBe('stale_delivery');
  const events = await admin.pool.query(
    "select 1 from outbox_events where store_id = any($1::uuid[]) and type = 'message.postback_received'",
    [[storeId, otherStore]],
  );
  expect(events.rowCount).toBe(0);
});

it('keeps the window open for a tap 20 hours after the last message', async () => {
  const storeId = await store();
  const connectionId = await connection(storeId);
  const service = app.get(MessagingService);
  await service.receiveInboundMessage(storeId, inbound(connectionId, 'first'));
  const tapTime = new Date(sentAt.getTime() + 20 * 60 * MINUTE_MS);
  expect(
    await service.receivePostback(storeId, {
      ...tap(connectionId),
      sentAt: tapTime,
      receivedAt: tapTime,
    }),
  ).toBe('stored');
  const { rows } = await admin.pool.query(
    'select window_expires_at as "expiresAt", last_inbound_at as "lastInboundAt" from conversations where store_id = $1',
    [storeId],
  );
  expect(rows).toEqual([
    { expiresAt: new Date(tapTime.getTime() + DAY_MS), lastInboundAt: tapTime },
  ]);
});

it('keeps the newest ad or post a customer came from and ignores a message with none', async () => {
  const storeId = await store(['chats']);
  const connectionId = await connection(storeId);
  const service = app.get(MessagingService);
  const later = (minutes: number) => new Date(sentAt.getTime() + minutes * MINUTE_MS);
  const read = async () =>
    (
      await admin.pool.query(
        'select referral_ad_id, referral_post_id, referral_title, referral_photo_url from conversations where store_id = $1',
        [storeId],
      )
    ).rows[0];

  await service.receiveInboundMessage(storeId, {
    ...inbound(connectionId, 'from-ad'),
    referral: {
      adId: '120000000001',
      postId: '55_66',
      title: 'Eid kurti',
      photoUrl: 'https://scontent.xx.fbcdn.net/ad.jpg',
    },
  });
  await service.receiveInboundMessage(storeId, {
    ...inbound(connectionId, 'plain'),
    sentAt: later(1),
    receivedAt: later(1),
  });
  expect(await read()).toEqual({
    referral_ad_id: '120000000001',
    referral_post_id: '55_66',
    referral_title: 'Eid kurti',
    referral_photo_url: 'https://scontent.xx.fbcdn.net/ad.jpg',
  });

  await service.receiveInboundMessage(storeId, {
    ...inbound(connectionId, 'from-other-ad'),
    sentAt: later(2),
    receivedAt: later(2),
    referral: { adId: '120000000002', postId: null, title: null, photoUrl: null },
  });
  await service.receiveInboundMessage(storeId, {
    ...inbound(connectionId, 'late-delivery'),
    sentAt: later(-1),
    receivedAt: later(3),
    referral: { adId: '120000000001', postId: null, title: null, photoUrl: null },
  });
  expect(await read()).toEqual({
    referral_ad_id: '120000000002',
    referral_post_id: null,
    referral_title: null,
    referral_photo_url: null,
  });
  const referral = await app.get(InboxService).referralOf(storeId, await conversationId(storeId));
  expect(referral).toEqual({
    adId: '120000000002',
    postId: null,
    title: null,
    photoUrl: null,
    channelConnectionId: connectionId,
    channel: 'messenger',
    referredAt: later(2),
  });
});

async function conversationId(storeId: string) {
  const rows = await admin.pool.query('select id from conversations where store_id = $1', [
    storeId,
  ]);
  return rows.rows[0].id as string;
}

it('clears an Instagram message the customer unsent and ignores a repeat or an unknown one', async () => {
  const storeId = await store();
  const account = await connection(storeId, 'instagram');
  const service = app.get(MessagingService);
  await service.receiveInboundMessage(storeId, {
    ...inbound(account, 'mid.unsent', 'গোপন কথা'),
    kind: 'instagram',
  });
  const unsend = (externalMessageId: string) =>
    app.get(InboundRemovalService).removeInstagramMessage(storeId, {
      externalAccountId: account,
      externalSenderId: 'sender-test',
      externalMessageId,
      removedAt: sentAt,
    });
  expect(await unsend('mid.unsent')).toBe('stored');
  expect(await unsend('mid.unsent')).toBe('unknown_message');
  expect(await unsend('mid.never-seen')).toBe('unknown_message');
  const { rows } = await admin.pool.query(
    'select body, removed_at from messages where store_id = $1',
    [storeId],
  );
  expect(rows).toEqual([{ body: null, removed_at: sentAt }]);
});
