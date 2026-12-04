import 'reflect-metadata';
import { randomUUID } from 'node:crypto';

import { Module, type INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import sharp from 'sharp';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';

import { createDatabase } from '@dakly/db/client';
import type { FileStorageDriver } from '@dakly/providers/file-storage/file-storage-driver';
import { FakeMalwareScanDriver } from '@dakly/providers/malware-scan/fake-malware-scan-driver';

import { DatabaseModule } from '../platform/database/database.module';
import { StoreTransaction } from '../platform/database/store-transaction';
import { FILE_STORAGE_DRIVER } from '../platform/file-storage/file-storage.provider';
import { ConversationReplyService } from './conversation-reply.service';
import { InboxModule } from './inbox.module';
import { InboxService } from './inbox.service';
import { MessagingModule } from './messaging.module';
import { MessagingService } from './messaging.service';

const maxStaffPhotoBytes = 5 * 1024 * 1024;

class TestModule {}
Module({ imports: [DatabaseModule, InboxModule, MessagingModule] })(TestModule);

const admin = createDatabase(process.env.DATABASE_ADMIN_URL!);
const fixtures: string[] = [];
const users: string[] = [];
let app: INestApplicationContext;

beforeAll(async () => {
  app = await NestFactory.createApplicationContext(TestModule, {
    logger: false,
    abortOnError: false,
  });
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
    await admin.pool.query('delete from users where id = any($1::uuid[])', [users]);
  } finally {
    await admin.pool.end();
  }
});

async function chatWithCustomer() {
  const storeId = randomUUID();
  const connectionId = randomUUID();
  fixtures.push(storeId);
  await admin.pool.query(
    "insert into stores (id, name, extensions) values ($1, 'Reply test', array['chats'])",
    [storeId],
  );
  await admin.pool.query(
    `insert into channel_connections (id, store_id, kind, external_account_id, display_name, connected_at)
     values ($1::uuid, $2, 'facebook_page', $1::text, 'Reply test', now() - interval '1 day')`,
    [connectionId, storeId],
  );
  const now = new Date();
  await app.get(MessagingService).receiveInboundMessage(storeId, {
    kind: 'facebook_page',
    externalAccountId: connectionId,
    externalMessageId: 'first',
    externalSenderId: 'sender-reply',
    content: 'দাম কত?',
    attachments: [],
    sentAt: now,
    receivedAt: now,
  });
  const { rows } = await admin.pool.query('select id from conversations where store_id = $1', [
    storeId,
  ]);
  return { storeId, conversationId: rows[0].id as string };
}

it('queues a staff reply once per operation key and reads the chat', async () => {
  const { storeId, conversationId } = await chatWithCustomer();
  const userId = randomUUID();
  await admin.pool.query("insert into users (id, name, email) values ($1, 'Staff', $2)", [
    userId,
    `${userId}@example.test`,
  ]);
  users.push(userId);
  const operationKey = randomUUID();
  const replies = app.get(ConversationReplyService);
  const first = await replies.reply(storeId, conversationId, userId, {
    body: 'Ji, 1300 taka',
    operationKey,
  });
  const again = await replies.reply(storeId, conversationId, userId, {
    body: 'Ji, 1300 taka',
    operationKey,
  });
  expect(again.messageId).toBe(first.messageId);
  const { rows } = await admin.pool.query(
    "select author_type, status, body from messages where store_id = $1 and direction = 'out'",
    [storeId],
  );
  expect(rows).toEqual([{ author_type: 'user', status: 'queued', body: 'Ji, 1300 taka' }]);

  const inbox = app.get(InboxService);
  expect((await inbox.get(storeId, conversationId)).unreadCount).toBe(1);
  expect((await inbox.markRead(storeId, conversationId)).unreadCount).toBe(0);
});

it('shows a single internal line for an AI handover with a reason', async () => {
  const { storeId, conversationId } = await chatWithCustomer();
  const other = await chatWithCustomer();
  const inbox = app.get(InboxService);
  const before = await inbox.get(storeId, conversationId);
  const handover = {
    reason: 'refund',
    returnAfterMinutes: null,
    summary: 'Private complaint',
  } as const;

  expect(await inbox.handOver(other.storeId, conversationId, handover)).toBeUndefined();
  await Promise.all([
    inbox.handOver(storeId, conversationId, handover),
    inbox.handOver(storeId, conversationId, handover),
  ]);

  expect(await inbox.get(storeId, conversationId)).toMatchObject({
    responder: 'human',
    handoverReason: 'refund',
    lastMessageFrom: before.lastMessageFrom,
    lastMessagePreview: before.lastMessagePreview,
    unreadCount: 1,
  });
  const thread = await inbox.messages(storeId, conversationId, { limit: 50 });
  expect(thread.items.filter(({ kind }) => kind === 'system')).toEqual([
    expect.objectContaining({
      body: 'Dakly AI called your team · Refund or exchange',
      authorType: 'system',
      status: 'received',
      sentAt: null,
    }),
  ]);
  expect((await inbox.replyHistory(storeId, conversationId, 50)).map(({ body }) => body)).toEqual([
    'দাম কত?',
  ]);
  const events = await admin.pool.query(
    "select id from outbox_events where store_id = $1 and type = 'message.send_requested'",
    [storeId],
  );
  expect(events.rows).toEqual([]);
});

it('hands an unambiguous active chat to staff once with a workflow line', async () => {
  const { storeId, conversationId } = await chatWithCustomer();
  const inbox = app.get(InboxService);
  const { contactId } = await inbox.get(storeId, conversationId);
  expect(
    (
      await Promise.all([
        inbox.handOverFromWorkflow(storeId, { contactId }),
        inbox.handOverFromWorkflow(storeId, { contactId }),
      ])
    ).sort(),
  ).toEqual(['already_human', 'handed_over']);
  expect(await inbox.get(storeId, conversationId)).toMatchObject({
    status: 'needs_you',
    responder: 'human',
  });
  expect(
    (await inbox.messages(storeId, conversationId, { limit: 50 })).items
      .filter(({ kind }) => kind === 'system')
      .map(({ body }) => body),
  ).toEqual(['A workflow handed this chat to your team']);
  const audit = await admin.pool.query(
    "select id from audit_log where store_id = $1 and entity_id = $2 and action = 'conversation.updated'",
    [storeId, conversationId],
  );
  expect(audit.rows).toHaveLength(1);
});

it('leaves an active chat untouched if Chats was switched off before workflow handover', async () => {
  const { storeId, conversationId } = await chatWithCustomer();
  const inbox = app.get(InboxService);
  const { contactId, status, responder } = await inbox.get(storeId, conversationId);
  await admin.pool.query("update stores set extensions = '{}' where id = $1", [storeId]);

  expect(await inbox.handOverFromWorkflow(storeId, { contactId, conversationId })).toBe(
    'no_active_chat',
  );

  const conversation = await admin.pool.query(
    'select status, responder from conversations where store_id = $1 and id = $2',
    [storeId, conversationId],
  );
  expect(conversation.rows).toEqual([{ status, responder }]);
  const effects = await admin.pool.query(
    `select id from messages where store_id = $1 and conversation_id = $2 and kind = 'system'
     union all
     select id from audit_log where store_id = $1 and entity_id = $2 and action = 'conversation.updated'`,
    [storeId, conversationId],
  );
  expect(effects.rows).toHaveLength(0);
});

it('uses an exact active chat or refuses ambiguous, closed, and foreign chats', async () => {
  const { storeId, conversationId } = await chatWithCustomer();
  const foreign = await chatWithCustomer();
  const inbox = app.get(InboxService);
  const { contactId } = await inbox.get(storeId, conversationId);
  const otherPage = randomUUID();
  const otherChat = randomUUID();
  await admin.pool.query(
    `insert into channel_connections (id, store_id, kind, external_account_id, display_name)
     values ($1::uuid, $2, 'facebook_page', $1::text, 'Another Page')`,
    [otherPage, storeId],
  );
  await admin.pool.query(
    `insert into conversations (id, store_id, contact_id, channel_connection_id, channel, status)
     values ($1, $2, $3, $4, 'messenger', 'open')`,
    [otherChat, storeId, contactId, otherPage],
  );
  expect(await inbox.handOverFromWorkflow(storeId, { contactId })).toBe('no_active_chat');
  const {
    rows: [trigger],
  } = await admin.pool.query<{ id: string }>(
    "select id from messages where store_id = $1 and conversation_id = $2 and direction = 'in'",
    [storeId, conversationId],
  );
  expect(
    await inbox.handOverFromWorkflow(storeId, { contactId, inboundMessageId: randomUUID() }),
  ).toBe('no_active_chat');
  expect(
    await inbox.handOverFromWorkflow(storeId, {
      contactId,
      conversationId: otherChat,
      inboundMessageId: trigger!.id,
    }),
  ).toBe('no_active_chat');
  expect(
    await inbox.handOverFromWorkflow(storeId, {
      contactId,
      conversationId: foreign.conversationId,
    }),
  ).toBe('no_active_chat');
  expect(
    await inbox.handOverFromWorkflow(storeId, { contactId: randomUUID(), conversationId }),
  ).toBe('no_active_chat');
  expect(
    await inbox.handOverFromWorkflow(storeId, { contactId, inboundMessageId: trigger!.id }),
  ).toBe('handed_over');
  expect(await inbox.get(storeId, otherChat)).toMatchObject({ status: 'open', responder: 'ai' });
  await admin.pool.query("update conversations set status = 'done' where id = $1", [otherChat]);
  expect(
    await inbox.handOverFromWorkflow(storeId, { contactId, inboundMessageId: 'missing' }),
  ).toBe('no_active_chat');
  expect(await inbox.handOverFromWorkflow(storeId, { contactId, conversationId: otherChat })).toBe(
    'no_active_chat',
  );
  expect(await inbox.handOverFromWorkflow(storeId, { contactId, conversationId })).toBe(
    'already_human',
  );
  expect(await inbox.get(storeId, otherChat)).toMatchObject({ status: 'done', responder: 'ai' });
});

it('rolls back the handover and its system line together', async () => {
  const { storeId, conversationId } = await chatWithCustomer();
  const inbox = app.get(InboxService);
  const failure = new Error('Stop the handover transaction');

  await expect(
    app.get(StoreTransaction).run(storeId, async () => {
      await inbox.handOver(storeId, conversationId, {
        reason: 'complaint',
        returnAfterMinutes: null,
        summary: 'Private complaint',
      });
      throw failure;
    }),
  ).rejects.toBe(failure);

  expect(await inbox.get(storeId, conversationId)).toMatchObject({
    responder: 'ai',
    handoverReason: null,
  });
  expect(
    (await inbox.messages(storeId, conversationId, { limit: 50 })).items.map(({ kind }) => kind),
  ).toEqual(['text']);
});

it('does not reply in a chat of another shop', async () => {
  const mine = await chatWithCustomer();
  const other = await chatWithCustomer();
  await expect(
    app.get(ConversationReplyService).reply(mine.storeId, other.conversationId, randomUUID(), {
      body: 'hello',
      operationKey: randomUUID(),
    }),
  ).rejects.toMatchObject({ code: 'CONVERSATION_NOT_FOUND' });
});

async function staffPhotoFixture() {
  const { storeId, conversationId } = await chatWithCustomer();
  const userId = randomUUID();
  await admin.pool.query("insert into users (id, name, email) values ($1, 'Staff', $2)", [
    userId,
    `${userId}@example.test`,
  ]);
  users.push(userId);
  const replies = app.get(ConversationReplyService);
  const storage = app.get<FileStorageDriver>(FILE_STORAGE_DRIVER);
  const contentType = 'image/jpeg';
  const jpeg = await sharp({
    create: { width: 3, height: 2, channels: 3, background: 'red' },
  })
    .jpeg()
    .withMetadata({ orientation: 6 })
    .toBuffer();
  async function upload(bytes: Uint8Array) {
    const photo = { contentType, sizeBytes: bytes.byteLength } as const;
    const { fileId, uploadUrl } = await replies.requestPhotoUpload(storeId, conversationId, photo);
    const put = await fetch(uploadUrl, {
      method: 'PUT',
      body: new Uint8Array(bytes),
      headers: { 'content-type': contentType },
    });
    expect(put.ok).toBe(true);
    return { ...photo, fileId };
  }
  const sendPhoto = (photo: Awaited<ReturnType<typeof upload>>) =>
    replies.reply(storeId, conversationId, userId, {
      body: '',
      operationKey: randomUUID(),
      photo,
    });
  const uploadKey = (fileId: string) => `stores/${storeId}/chat_photos/${fileId}`;
  const queued = () =>
    admin.pool.query(
      "select kind, body, attachments from messages where store_id = $1 and direction = 'out'",
      [storeId],
    );
  return { jpeg, upload, uploadKey, sendPhoto, queued, storage, contentType };
}

it('queues a screened staff photo that a signed upload cannot replace', async () => {
  const { jpeg, upload, uploadKey, sendPhoto, queued, storage, contentType } =
    await staffPhotoFixture();
  const tail = Buffer.from('<html>trailing non-image content</html>');
  const photo = await upload(Buffer.concat([jpeg, tail]));

  await sendPhoto(photo);

  const { rows } = await queued();
  expect(rows).toMatchObject([
    {
      kind: 'image',
      body: '',
      attachments: [{ kind: 'image', status: 'stored', objectKey: expect.any(String) }],
    },
  ]);
  const key = rows[0]!.attachments[0].objectKey;
  expect(key).not.toBe(uploadKey(photo.fileId));
  await storage.writeBytes(
    uploadKey(photo.fileId),
    Buffer.from('raw upload replaced'),
    contentType,
  );
  const stored = await storage.readBytes(key, maxStaffPhotoBytes);
  expect(stored.kind).toBe('found');
  if (stored.kind !== 'found') throw new Error('The queued photo was not stored');
  const metadata = await sharp(stored.bytes).metadata();
  expect(metadata).toMatchObject({ format: 'jpeg', width: 2, height: 3 });
  expect(metadata.exif).toBeUndefined();
  expect(Buffer.from(stored.bytes).includes(tail)).toBe(false);
});

const invalidPhoto = { code: 'CONVERSATION_PHOTO_INVALID' };

it('does not queue a staff photo with false size or media type', async () => {
  const { jpeg, upload, sendPhoto, queued } = await staffPhotoFixture();
  const photo = await upload(jpeg);
  await expect(sendPhoto({ ...photo, sizeBytes: 999 })).rejects.toMatchObject(invalidPhoto);
  await expect(sendPhoto(await upload(await sharp(jpeg).png().toBuffer()))).rejects.toMatchObject(
    invalidPhoto,
  );
  expect((await queued()).rows).toHaveLength(0);
});

it.each(['infected', 'unavailable'] as const)(
  'does not queue a staff photo when the scanner returns %s',
  async (verdict) => {
    const { jpeg, upload, sendPhoto, queued } = await staffPhotoFixture();
    const eicar = Buffer.from(
      'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*',
    );
    const photo = await upload(Buffer.concat([jpeg, eicar]));
    const scan = vi
      .spyOn(FakeMalwareScanDriver.prototype, 'scan')
      .mockImplementationOnce(async (bytes) =>
        Buffer.from(bytes).includes(eicar) ? verdict : 'clean',
      );
    try {
      await expect(sendPhoto(photo)).rejects.toMatchObject(invalidPhoto);
      expect((await queued()).rows).toHaveLength(0);
    } finally {
      scan.mockRestore();
    }
  },
);

it('does not queue an oversized stored staff photo', async () => {
  const { jpeg, upload, uploadKey, sendPhoto, queued, storage, contentType } =
    await staffPhotoFixture();
  const photo = await upload(jpeg);
  await storage.writeBytes(
    uploadKey(photo.fileId),
    Buffer.alloc(maxStaffPhotoBytes + 1),
    contentType,
  );
  await expect(sendPhoto(photo)).rejects.toMatchObject(invalidPhoto);
  expect((await queued()).rows).toHaveLength(0);
});
