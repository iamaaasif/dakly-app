import 'reflect-metadata';
import { randomUUID } from 'node:crypto';

import { Module, type INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import sharp from 'sharp';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';

import { createDatabase } from '@dakly/db/client';
import {
  MetaRequestError,
  type ChannelDriver,
  type MediaDownload,
} from '@dakly/providers/channel/channel-driver';
import { FakeMetaChannelDriver } from '@dakly/providers/channel/meta/fake-meta-channel-driver';
import type { FileStorageDriver } from '@dakly/providers/file-storage/file-storage-driver';
import { FakeMalwareScanDriver } from '@dakly/providers/malware-scan/fake-malware-scan-driver';

import { resetEnvForTests } from '../platform/config/env';
import { EnvelopeEncryption } from '../platform/crypto/envelope-encryption';
import { DatabaseModule } from '../platform/database/database.module';
import { FILE_STORAGE_DRIVER } from '../platform/file-storage/file-storage.provider';
import { MINUTE_MS } from '../platform/time';
import { InboundAttachmentsModule } from './inbound-attachments.module';
import { InboundAttachmentsService } from './inbound-attachments.service';
import { InboundMediaReadingService } from './inbound-media-reading.service';
import { CopyMessageAttachmentsJob } from './jobs/copy-message-attachments.job';
import { MessagingModule } from './messaging.module';
import { MessagingService } from './messaging.service';

class TestModule {}
Module({
  imports: [DatabaseModule, MessagingModule, InboundAttachmentsModule],
  providers: [CopyMessageAttachmentsJob],
})(TestModule);

const admin = createDatabase(process.env.DATABASE_ADMIN_URL!);
const fixtures: string[] = [];
const sentAt = new Date('2026-11-19T03:00:00Z');
const stored = new Map<string, { bytes: Uint8Array; contentType: string }>();
let app: INestApplicationContext;
let photoBytes: Buffer;
let download: ReturnType<typeof vi.fn<ChannelDriver['downloadMedia']>>;

beforeAll(async () => {
  vi.stubEnv('META_CHANNEL_DRIVER', 'fake');
  vi.stubEnv('META_OAUTH_REDIRECT_URI', 'http://localhost:3000/integrations/meta');
  vi.stubEnv('R2_ENDPOINT', 'http://127.0.0.1:1');
  vi.stubEnv('R2_BUCKET', 'unused');
  vi.stubEnv('R2_ACCESS_KEY_ID', 'unused');
  vi.stubEnv('R2_SECRET_ACCESS_KEY', 'unused');
  resetEnvForTests();
  app = await NestFactory.createApplicationContext(TestModule, { logger: false });
  photoBytes = await sharp({ create: { width: 3, height: 2, channels: 3, background: 'red' } })
    .withMetadata({ orientation: 6 })
    .jpeg()
    .toBuffer();
  vi.spyOn(app.get<FileStorageDriver>(FILE_STORAGE_DRIVER), 'writeBytes').mockImplementation(
    async (key, bytes, contentType) => {
      stored.set(key, { bytes, contentType });
    },
  );
  download = vi.spyOn(FakeMetaChannelDriver.prototype, 'downloadMedia');
  // Reading has its own spec; these tests are about the copy.
  vi.spyOn(InboundMediaReadingService.prototype, 'read').mockResolvedValue();
});

beforeEach(() => {
  stored.clear();
  download.mockReset();
});

afterAll(async () => {
  try {
    await app?.close();
    for (const table of [
      'outbox_events',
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
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    resetEnvForTests();
  }
});

async function shop(kind: 'facebook_page' | 'whatsapp' = 'facebook_page') {
  const storeId = randomUUID();
  const connectionId = randomUUID();
  await admin.pool.query('insert into stores (id, name, extensions) values ($1, $2, $3)', [
    storeId,
    'Attachment test',
    [],
  ]);
  fixtures.push(storeId);
  const secret = app
    .get(EnvelopeEncryption)
    .encrypt(
      { owner: 'store', storeId, purpose: 'channel-access-token' },
      Buffer.from(
        kind === 'whatsapp' ? 'fake-whatsapp-business-credential' : 'fake-rina-page-credential',
      ),
    );
  await admin.pool.query(
    `insert into channel_connections
    (id, store_id, kind, external_account_id, display_name, connected_at, access_token_ciphertext, key_version)
    values ($1, $2, $7, $6, 'Attachment test', $3, $4, $5)`,
    [
      connectionId,
      storeId,
      new Date(sentAt.getTime() - 2 * MINUTE_MS),
      secret.ciphertext,
      secret.keyVersion,
      connectionId,
      kind,
    ],
  );
  return { storeId, connectionId, kind };
}

function receive(
  {
    storeId,
    connectionId,
    kind,
  }: { storeId: string; connectionId: string; kind?: 'facebook_page' | 'whatsapp' },
  externalMessageId: string,
  input: {
    content: string | null;
    attachments: { kind: 'image' | 'voice' | 'video' | 'file'; sourceUrl: string }[];
  },
) {
  return app.get(MessagingService).receiveInboundMessage(storeId, {
    kind: kind ?? 'facebook_page',
    externalAccountId: connectionId,
    externalSenderId: 'sender-test',
    externalMessageId,
    sentAt,
    receivedAt: sentAt,
    ...input,
  });
}

async function onlyMessage(storeId: string) {
  const { rows } = await admin.pool.query(
    'select id, kind, body, attachments from messages where store_id = $1',
    [storeId],
  );
  expect(rows).toHaveLength(1);
  return rows[0] as { id: string; kind: string; body: string | null; attachments: unknown };
}

const photo = { kind: 'image', sourceUrl: 'https://scontent.xx.fbcdn.net/photo' } as const;
const downloaded = (overrides: Partial<Extract<MediaDownload, { kind: 'downloaded' }>> = {}) =>
  ({
    kind: 'downloaded',
    bytes: photoBytes,
    contentType: 'image/jpeg',
    ...overrides,
  }) satisfies MediaDownload;

it('saves an attachment-only message once when Meta delivers it twice', async () => {
  const shopA = await shop();
  const results = await Promise.all([
    receive(shopA, 'photo-1', { content: null, attachments: [photo] }),
    receive(shopA, 'photo-1', { content: null, attachments: [photo] }),
  ]);
  expect(results.sort()).toEqual(['duplicate', 'stored']);
  expect(await onlyMessage(shopA.storeId)).toMatchObject({
    kind: 'image',
    body: null,
    attachments: [{ kind: 'image', status: 'pending', sourceUrl: photo.sourceUrl }],
  });
  const events = await admin.pool.query(
    "select type from outbox_events where store_id = $1 and type = 'message.attachments_requested'",
    [shopA.storeId],
  );
  expect(events.rows).toHaveLength(1);
  const preview = await admin.pool.query(
    'select last_message_preview from conversations where store_id = $1',
    [shopA.storeId],
  );
  expect(preview.rows).toEqual([{ last_message_preview: 'Photo' }]);
});

it('keeps the text of a message that came with an attachment', async () => {
  const shopA = await shop();
  await receive(shopA, 'caption-1', { content: 'এই রংটা আছে?', attachments: [photo] });
  expect(await onlyMessage(shopA.storeId)).toMatchObject({
    kind: 'text',
    body: 'এই রংটা আছে?',
    attachments: [{ status: 'pending' }],
  });
});

it('copies the media once and does not download it again on a second run', async () => {
  const shopA = await shop();
  await receive(shopA, 'photo-2', { content: null, attachments: [photo] });
  const { id } = await onlyMessage(shopA.storeId);
  const trailer = Buffer.from('trailing fixture text');
  download.mockResolvedValue(downloaded({ bytes: Buffer.concat([photoBytes, trailer]) }));
  const job = app.get(CopyMessageAttachmentsJob);
  const data = {
    id: randomUUID(),
    type: 'message.attachments_requested',
    storeId: shopA.storeId,
    occurredAt: sentAt.toISOString(),
    payload: { messageId: id },
  };

  await job.handle(data, false);
  await job.handle(data, false);

  const key = `stores/${shopA.storeId}/messages/${id}/0/screened`;
  expect(download).toHaveBeenCalledTimes(1);
  expect(download.mock.calls[0]?.slice(0, 2)).toEqual([
    'fake-rina-page-credential',
    photo.sourceUrl,
  ]);
  const storedPhoto = stored.get(key)!;
  expect(storedPhoto.contentType).toBe('image/jpeg');
  expect(Buffer.from(storedPhoto.bytes).includes(trailer)).toBe(false);
  const metadata = await sharp(storedPhoto.bytes).metadata();
  expect(metadata).toMatchObject({ format: 'jpeg', width: 2, height: 3 });
  expect(metadata.orientation).toBeUndefined();
  expect(metadata.exif).toBeUndefined();
  expect((await onlyMessage(shopA.storeId)).attachments).toEqual([
    {
      kind: 'image',
      status: 'stored',
      objectKey: key,
      contentType: 'image/jpeg',
      sizeBytes: storedPhoto.bytes.byteLength,
    },
  ]);
});

it('retries once after a Meta outage and then stores the media', async () => {
  const shopA = await shop();
  await receive(shopA, 'photo-3', { content: null, attachments: [photo] });
  const { id } = await onlyMessage(shopA.storeId);
  download
    .mockRejectedValueOnce(new MetaRequestError('unavailable'))
    .mockResolvedValueOnce(downloaded());
  const job = app.get(CopyMessageAttachmentsJob);
  const data = {
    id: randomUUID(),
    type: 'message.attachments_requested',
    storeId: shopA.storeId,
    occurredAt: sentAt.toISOString(),
    payload: { messageId: id },
  };

  await expect(job.handle(data, false)).rejects.toMatchObject({
    code: 'ATTACHMENT_COPY_UNAVAILABLE',
  });
  expect((await onlyMessage(shopA.storeId)).attachments).toMatchObject([{ status: 'pending' }]);
  await job.handle(data, false);

  expect((await onlyMessage(shopA.storeId)).attachments).toMatchObject([{ status: 'stored' }]);
});

it('records the failure on the last attempt instead of retrying forever', async () => {
  const shopA = await shop();
  await receive(shopA, 'photo-4', { content: null, attachments: [photo] });
  const { id } = await onlyMessage(shopA.storeId);
  download.mockRejectedValue(new MetaRequestError('unavailable'));

  await app.get(CopyMessageAttachmentsJob).handle(
    {
      id: randomUUID(),
      type: 'message.attachments_requested',
      storeId: shopA.storeId,
      occurredAt: sentAt.toISOString(),
      payload: { messageId: id },
    },
    true,
  );

  expect((await onlyMessage(shopA.storeId)).attachments).toEqual([
    { kind: 'image', status: 'failed', reason: 'unavailable' },
  ]);
});

it.each([
  ['an expired link', { kind: 'expired' }, 'expired'],
  ['a file over the size limit', { kind: 'too_large' }, 'too_large'],
  ['a type that is not allowed', downloaded({ contentType: 'text/html' }), 'type_not_allowed'],
] as const)(
  'marks %s as failed with a reason and stores nothing',
  async (_name, result, reason) => {
    const shopA = await shop();
    await receive(shopA, `bad-${reason}`, { content: null, attachments: [photo] });
    const { id } = await onlyMessage(shopA.storeId);
    download.mockResolvedValue(result);

    await app.get(CopyMessageAttachmentsJob).handle(
      {
        id: randomUUID(),
        type: 'message.attachments_requested',
        storeId: shopA.storeId,
        occurredAt: sentAt.toISOString(),
        payload: { messageId: id },
      },
      false,
    );

    expect((await onlyMessage(shopA.storeId)).attachments).toEqual([
      { kind: 'image', status: 'failed', reason },
    ]);
    expect(stored.size).toBe(0);
  },
);

it.each(['infected', 'false image type', 'too many bytes', 'scanner unavailable'] as const)(
  'keeps a photo out of storage and the AI on %s',
  async (reason) => {
    const shopA = await shop();
    await receive(shopA, 'unsafe-photo', { content: null, attachments: [photo] });
    const { id } = await onlyMessage(shopA.storeId);
    let bytes = photoBytes;
    if (reason === 'false image type') bytes = await sharp(photoBytes).png().toBuffer();
    if (reason === 'too many bytes') bytes = Buffer.alloc(8 * 1024 * 1024 + 1);
    download.mockResolvedValue(downloaded({ bytes }));
    if (reason === 'infected' || reason === 'scanner unavailable') {
      vi.spyOn(FakeMalwareScanDriver.prototype, 'scan').mockResolvedValueOnce(
        reason === 'infected' ? 'infected' : 'unavailable',
      );
    }
    const job = app.get(CopyMessageAttachmentsJob);
    await job.handle(
      {
        id: randomUUID(),
        type: 'message.attachments_requested',
        storeId: shopA.storeId,
        occurredAt: sentAt.toISOString(),
        payload: { messageId: id },
      },
      true,
    );
    expect(stored.size).toBe(0);
    const expected = {
      infected: 'rejected',
      'false image type': 'type_not_allowed',
      'too many bytes': 'too_large',
      'scanner unavailable': 'unavailable',
    };
    expect((await onlyMessage(shopA.storeId)).attachments).toEqual([
      { kind: 'image', status: 'failed', reason: expected[reason] },
    ]);
  },
);

const opus = Buffer.alloc(64);
opus.write('OggS');
opus.write('OpusHead', 28);

const pdf = Buffer.from('%PDF-1.7\n%%EOF\n');
const plainText = Buffer.from('অর্ডারের রসিদ');
const documentAttachment = {
  kind: 'file',
  sourceUrl: 'https://scontent.xx.fbcdn.net/document',
} as const;

async function inboundDocument(contentType: string, bytes: Uint8Array) {
  const store = await shop();
  await receive(store, 'document', { content: null, attachments: [documentAttachment] });
  const { id } = await onlyMessage(store.storeId);
  download.mockResolvedValue(downloaded({ contentType, bytes }));
  const service = app.get(InboundAttachmentsService);
  return {
    copy: (finalAttempt: boolean) => service.copy(store.storeId, id, finalAttempt),
    message: () => onlyMessage(store.storeId),
    key: `stores/${store.storeId}/messages/${id}/0/screened`,
  };
}

it.each([
  ['application/pdf', pdf],
  ['text/plain', plainText],
])('stores a clean %s attachment unchanged', async (contentType, bytes) => {
  const { copy, message, key } = await inboundDocument(contentType, bytes);
  await copy(true);
  expect(stored.get(key)).toEqual({ bytes, contentType });
  expect((await message()).attachments).toEqual([
    { kind: 'file', status: 'stored', objectKey: key, contentType, sizeBytes: bytes.byteLength },
  ]);
});

it.each([
  ['a false PDF type', 'application/pdf', plainText, 'type_not_allowed'],
  ['a PDF declared as text', 'text/plain', pdf, 'type_not_allowed'],
  ['binary bytes declared as text', 'text/plain', Buffer.from([0xff]), 'type_not_allowed'],
  ['an empty text attachment', 'text/plain', Buffer.alloc(0), 'type_not_allowed'],
  ['an oversized PDF', 'application/pdf', Buffer.alloc(25 * 1024 * 1024 + 1), 'too_large'],
])('keeps %s out of storage', async (_name, contentType, bytes, reason) => {
  const { copy, message } = await inboundDocument(contentType, bytes);
  await copy(true);
  expect(stored.size).toBe(0);
  expect((await message()).attachments).toEqual([{ kind: 'file', status: 'failed', reason }]);
});

it('keeps an infected PDF out of storage', async () => {
  const eicar = Buffer.from(
    'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*',
  );
  const bytes = Buffer.concat([pdf, eicar]);
  const { copy, message } = await inboundDocument('application/pdf', bytes);
  const scan = vi.spyOn(FakeMalwareScanDriver.prototype, 'scan').mockResolvedValueOnce('infected');
  try {
    await copy(true);
    expect(scan).toHaveBeenCalledWith(bytes);
    expect(stored.size).toBe(0);
    expect((await message()).attachments).toEqual([
      { kind: 'file', status: 'failed', reason: 'rejected' },
    ]);
  } finally {
    scan.mockRestore();
  }
});

it('retries a document when its scanner is unavailable and fails closed on the last try', async () => {
  const { copy, message } = await inboundDocument('text/plain', plainText);
  const scan = vi.spyOn(FakeMalwareScanDriver.prototype, 'scan').mockResolvedValue('unavailable');
  try {
    await expect(copy(false)).rejects.toMatchObject({ code: 'ATTACHMENT_COPY_UNAVAILABLE' });
    expect((await message()).attachments).toEqual([{ ...documentAttachment, status: 'pending' }]);
    expect(stored.size).toBe(0);
    await copy(true);
    expect(stored.size).toBe(0);
    expect((await message()).attachments).toEqual([
      { kind: 'file', status: 'failed', reason: 'unavailable' },
    ]);
  } finally {
    scan.mockRestore();
  }
});

it.each([
  ['voice', 'audio/ogg'],
  ['video', 'video/mp4'],
  ['file', 'application/msword'],
  ['file', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  ['file', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
] as const)('rejects false %s attachment type %s', async (kind, contentType) => {
  const store = await shop();
  await receive(store, 'false-type', {
    content: null,
    attachments: [{ ...documentAttachment, kind }],
  });
  const { id } = await onlyMessage(store.storeId);
  download.mockResolvedValue(downloaded({ contentType, bytes: plainText }));
  await app.get(InboundAttachmentsService).copy(store.storeId, id, true);
  expect(stored.size).toBe(0);
  expect((await onlyMessage(store.storeId)).attachments).toEqual([
    { kind, status: 'failed', reason: 'type_not_allowed' },
  ]);
});

it('does not store a voice attachment the malware scanner rejects', async () => {
  const store = await shop();
  await receive(store, 'infected-voice', {
    content: null,
    attachments: [{ ...documentAttachment, kind: 'voice' }],
  });
  const { id } = await onlyMessage(store.storeId);
  download.mockResolvedValue(downloaded({ contentType: 'audio/ogg', bytes: opus }));
  const scan = vi.spyOn(FakeMalwareScanDriver.prototype, 'scan').mockResolvedValueOnce('infected');
  try {
    await app.get(InboundAttachmentsService).copy(store.storeId, id, true);
    expect(stored.size).toBe(0);
    expect((await onlyMessage(store.storeId)).attachments).toEqual([
      { kind: 'voice', status: 'failed', reason: 'rejected' },
    ]);
  } finally {
    scan.mockRestore();
  }
});

it("does not copy another store's message", async () => {
  const shopA = await shop();
  const shopB = await shop();
  await receive(shopA, 'photo-5', { content: null, attachments: [photo] });
  const { id } = await onlyMessage(shopA.storeId);
  download.mockResolvedValue(downloaded());

  await app.get(CopyMessageAttachmentsJob).handle(
    {
      id: randomUUID(),
      type: 'message.attachments_requested',
      storeId: shopB.storeId,
      occurredAt: sentAt.toISOString(),
      payload: { messageId: id },
    },
    false,
  );

  expect(download).not.toHaveBeenCalled();
  expect((await onlyMessage(shopA.storeId)).attachments).toMatchObject([{ status: 'pending' }]);
});

it('copies a WhatsApp voice note with the business credential', async () => {
  const shopA = await shop('whatsapp');
  const voice = { kind: 'voice', sourceUrl: 'https://graph.facebook.com/v27.0/5551' } as const;
  await receive(shopA, 'wamid.voice-1', { content: null, attachments: [voice] });
  const { id } = await onlyMessage(shopA.storeId);
  download.mockResolvedValue(downloaded({ contentType: 'audio/ogg', bytes: opus }));

  await app.get(CopyMessageAttachmentsJob).handle(
    {
      id: randomUUID(),
      type: 'message.attachments_requested',
      storeId: shopA.storeId,
      occurredAt: sentAt.toISOString(),
      payload: { messageId: id },
    },
    false,
  );

  expect(download.mock.calls[0]?.slice(0, 2)).toEqual([
    'fake-whatsapp-business-credential',
    voice.sourceUrl,
  ]);
  expect((await onlyMessage(shopA.storeId)).attachments).toMatchObject([
    { kind: 'voice', status: 'stored', contentType: 'audio/ogg' },
  ]);
});
