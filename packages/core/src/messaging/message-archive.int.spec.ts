import { randomUUID } from 'node:crypto';
import { gunzipSync } from 'node:zlib';

import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createDatabase } from '@dakly/db/client';
import type { FileStorageDriver } from '@dakly/providers/file-storage/file-storage-driver';

import { OwnerIsolationFixture } from '../../test/owner-isolation-fixture';
import { TenantDatabase } from '../platform/database/tenant-database';
import { ErasedContactFilesService } from './erased-contact-files.service';
import { MessageArchiveRepository } from './message-archive.repository';
import { MessageArchiveService, messageArchiveKey } from './message-archive.service';

class MemoryStorage {
  readonly objects = new Map<string, Uint8Array>();
  readonly contentTypes = new Map<string, string>();
  readonly hiddenFromList = new Set<string>();
  failWrites = false;
  beforeWrite?: (key: string) => Promise<void>;
  afterWrite?: (key: string) => Promise<void>;
  pageSize = Number.POSITIVE_INFINITY;
  beforeDelete?: (key: string) => void;
  beforeList?: (prefix: string) => void;

  async writeBytes(key: string, body: Uint8Array, contentType: string) {
    if (this.failWrites) throw new Error('R2 is down');
    await this.beforeWrite?.(key);
    this.objects.set(key, body);
    this.contentTypes.set(key, contentType);
    await this.afterWrite?.(key);
  }

  async writeText(key: string, body: string, contentType: string) {
    this.objects.set(key, Buffer.from(body));
    this.contentTypes.set(key, contentType);
  }

  async readBytes(key: string, maxBytes: number) {
    const bytes = this.objects.get(key);
    if (!bytes) return { kind: 'missing' } as const;
    if (bytes.byteLength > maxBytes) return { kind: 'too_large' } as const;
    return { kind: 'found', bytes } as const;
  }

  async deleteObject(key: string) {
    this.beforeDelete?.(key);
    this.objects.delete(key);
    this.contentTypes.delete(key);
  }

  async listObjects(prefix: string, token?: string) {
    this.beforeList?.(prefix);
    const keys = [...this.objects.keys()]
      .filter((key) => key.startsWith(prefix) && !this.hiddenFromList.has(key))
      .filter((key) => !token || key > token)
      .sort();
    const page = keys.slice(0, this.pageSize);
    return {
      objects: page.map((key) => ({ key, lastModified: new Date() })),
      nextToken: keys.length > page.length ? (page.at(-1) ?? null) : null,
    };
  }

  async getObjectMetadata(key: string) {
    const body = this.objects.get(key);
    return body
      ? {
          contentType: this.contentTypes.get(key) ?? 'application/gzip',
          sizeBytes: body.byteLength,
        }
      : null;
  }
}

describe('message archive (Postgres)', () => {
  const fixture = new OwnerIsolationFixture();
  const owner = fixture.connection.pool;
  const storage = new MemoryStorage();
  // The app role is what runs in production, so row level security and grants apply.
  const app = createDatabase(process.env.DATABASE_URL!);
  const archiveStorage = storage as unknown as FileStorageDriver;
  const tenant = new TenantDatabase(app.db);
  const makeService = () =>
    new MessageArchiveService(new MessageArchiveRepository(tenant), archiveStorage);
  const service = makeService();
  const erasedFiles = new ErasedContactFilesService(archiveStorage);

  async function eraseDatabaseChat(contactId: string, chatId: string): Promise<string[]> {
    return tenant.forStore(fixture.a, async (tx) => {
      // The production erasure locks the contact before removing its messages and conversation.
      await tx.execute(
        sql`select id from contacts where store_id = ${fixture.a} and id = ${contactId} for update`,
      );
      const { rows } = await tx.execute<{ key: string }>(sql`
        with removed as (
          delete from messages where store_id = ${fixture.a} and conversation_id = ${chatId}
          returning attachments
        )
        select attachment->>'objectKey' as key from removed,
          jsonb_array_elements(attachments) as attachment where attachment->>'objectKey' is not null`);
      await tx.execute(
        sql`delete from conversations where store_id = ${fixture.a} and id = ${chatId}`,
      );
      await tx.execute(
        sql`delete from contacts where store_id = ${fixture.a} and id = ${contactId}`,
      );
      return rows.map(({ key }) => key);
    });
  }

  async function eraseChat(contactId: string, chatId: string) {
    const attachmentKeys = await eraseDatabaseChat(contactId, chatId);
    await erasedFiles.deleteFiles(fixture.a, [chatId], attachmentKeys);
  }
  const identities = new Map<string, string>();
  const contactIds: string[] = [];
  const connectionIds: string[] = [];
  const first = randomUUID();
  const second = randomUUID();
  const other = randomUUID();

  async function conversation(storeId: string, id: string) {
    const contactId = randomUUID();
    const connectionId = randomUUID();
    contactIds.push(contactId);
    connectionIds.push(connectionId);
    await owner.query(
      "insert into contacts (id, store_id, source, kind) values ($1, $2, 'messenger', 'chat_only')",
      [contactId, storeId],
    );
    await owner.query(
      `insert into channel_connections (id, store_id, kind, external_account_id, display_name)
       values ($1::uuid, $2, 'facebook_page', $1::text, 'Archive fixture')`,
      [connectionId, storeId],
    );
    await owner.query(
      `insert into conversations (id, store_id, contact_id, channel_connection_id, channel)
       values ($1, $2, $3, $4, 'messenger')`,
      [id, storeId, contactId, connectionId],
    );
    const identityId = randomUUID();
    identities.set(id, identityId);
    await owner.query(
      `insert into contact_identities (id, store_id, contact_id, channel_connection_id, channel, external_id)
       values ($1::uuid, $2, $3, $4, 'messenger', $1::text)`,
      [identityId, storeId, contactId, connectionId],
    );
    return contactId;
  }

  async function message(storeId: string, conversationId: string, body: string, createdAt: string) {
    await owner.query(
      `insert into messages (id, store_id, conversation_id, direction, author_type, kind, status, body, created_at, sender_identity_id)
       values ($1, $2, $3, 'in', 'customer', 'text', 'received', $4, $5, $6)`,
      [randomUUID(), storeId, conversationId, body, createdAt, identities.get(conversationId)],
    );
  }

  const remaining = async (storeId: string) =>
    (
      await owner.query('select count(*)::int as total from messages where store_id = $1', [
        storeId,
      ])
    ).rows[0].total as number;
  const lines = (storeId: string, conversationId: string, month: string) =>
    gunzipSync(storage.objects.get(messageArchiveKey(storeId, { conversationId, month }))!)
      .toString()
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line) as { body: string });

  beforeAll(async () => {
    await fixture.setup();
    await conversation(fixture.a, first);
    await conversation(fixture.a, second);
    await conversation(fixture.b, other);
    await message(fixture.a, first, 'ডেলিভারি চার্জ কত?', '2015-06-03T04:00:00Z');
    await message(fixture.a, first, '১২০ টাকা', '2015-06-03T04:05:00Z');
    await message(fixture.a, first, 'ধন্যবাদ', '2015-07-01T04:00:00Z');
    await message(fixture.a, second, 'অর্ডার দেব', '2015-06-20T04:00:00Z');
    await message(fixture.a, first, 'নতুন বার্তা', new Date().toISOString());
    await message(fixture.b, other, 'অন্য দোকান', '2015-06-03T04:00:00Z');
  });
  afterAll(async () => {
    await owner.query('delete from messages where store_id = any($1::uuid[])', [
      [fixture.a, fixture.b],
    ]);
    await owner.query('delete from conversations where store_id = any($1::uuid[])', [
      [fixture.a, fixture.b],
    ]);
    await owner.query('delete from contact_identities where store_id = any($1::uuid[])', [
      [fixture.a, fixture.b],
    ]);
    await owner.query('delete from channel_connections where id = any($1::uuid[])', [
      connectionIds,
    ]);
    await owner.query('delete from contacts where id = any($1::uuid[])', [contactIds]);
    await Promise.all([fixture.close(), app.pool.end()]);
  });

  it('keeps every message when the export fails', async () => {
    storage.failWrites = true;
    await expect(service.archiveExpired(fixture.a)).rejects.toThrow('R2 is down');
    storage.failWrites = false;
    expect(await remaining(fixture.a)).toBe(5);
  });

  it('writes one object per conversation and month, then deletes only those rows', async () => {
    await service.archiveExpired(fixture.a);

    expect(lines(fixture.a, first, '2015-06').map(({ body }) => body)).toEqual([
      'ডেলিভারি চার্জ কত?',
      '১২০ টাকা',
    ]);
    expect(lines(fixture.a, first, '2015-07').map(({ body }) => body)).toEqual(['ধন্যবাদ']);
    expect(lines(fixture.a, second, '2015-06')).toHaveLength(1);
    expect(
      [...storage.objects.keys()].filter((key) => key.includes('/archive/messages/')),
    ).toHaveLength(3);
    expect(await remaining(fixture.a)).toBe(1);
    expect(await remaining(fixture.b)).toBe(1);
  });

  it('does nothing on a rerun', async () => {
    const before = [...storage.objects.keys()];
    await service.archiveExpired(fixture.a);
    expect([...storage.objects.keys()]).toEqual(before);
    expect(await remaining(fixture.a)).toBe(1);
  });

  it('does not restore an erased chat when its archive upload finishes after file erasure', async () => {
    const chatId = randomUUID();
    const contactId = await conversation(fixture.a, chatId);
    await message(
      fixture.a,
      chatId,
      'Synthetic message requested for erasure',
      '2015-08-03T04:00:00Z',
    );
    const archiveKey = messageArchiveKey(fixture.a, { conversationId: chatId, month: '2015-08' });
    storage.beforeWrite = async (key) => {
      if (key !== archiveKey) return;
      await eraseChat(contactId, chatId);
      expect(storage.objects.has(archiveKey)).toBe(false);
    };

    try {
      const outcome = await service.archiveExpired(fixture.a).catch((error: unknown) => error);
      expect(storage.objects.has(archiveKey)).toBe(false);
      expect(outcome).toBeUndefined();
      expect(await remaining(fixture.b)).toBe(1);
    } finally {
      storage.beforeWrite = undefined;
    }
  });

  it('finds a late put after the first retry saw no object or source messages', async () => {
    const chatId = randomUUID();
    const contactId = await conversation(fixture.a, chatId);
    await message(
      fixture.a,
      chatId,
      'Synthetic message interrupted during archiving',
      '2015-09-03T04:00:00Z',
    );
    const group = { conversationId: chatId, month: '2015-09' };
    const key = messageArchiveKey(fixture.a, group);
    const otherKey = messageArchiveKey(fixture.b, group);
    const liveKey = messageArchiveKey(fixture.a, { conversationId: first, month: '2015-06' });
    storage.objects.set(otherKey, Buffer.from('different store'));
    const untracked = messageArchiveKey(fixture.a, {
      conversationId: randomUUID(),
      month: '2015-09',
    });
    const priorArchive = storage.objects.get(liveKey);
    if (!priorArchive) throw new Error('Expected the existing archive fixture');
    storage.objects.set(untracked, priorArchive);
    let delayed: Uint8Array | undefined;
    storage.beforeWrite = async (written) => {
      if (written === key) await eraseChat(contactId, chatId);
    };
    storage.afterWrite = async (written) => {
      if (written !== key) return;
      delayed = storage.objects.get(key);
      storage.objects.delete(key);
      throw new Error('R2 response lost');
    };

    try {
      await expect(service.archiveExpired(fixture.a)).rejects.toThrow('R2 response lost');
    } finally {
      storage.beforeWrite = undefined;
      storage.afterWrite = undefined;
    }

    await makeService().archiveExpired(fixture.a);
    expect(storage.objects.has(key)).toBe(false);
    const pending = [...storage.objects.keys()].find((objectKey) =>
      objectKey.startsWith(`stores/${fixture.a}/archive/pending/2015-09/`),
    );
    expect(pending).toBeDefined();
    expect(pending).not.toContain(chatId);
    if (!delayed) throw new Error('Expected an upload waiting to reach R2');
    storage.objects.set(key, delayed);
    storage.pageSize = 1;
    try {
      await makeService().archiveExpired(fixture.a);
      expect(storage.objects.has(key)).toBe(false);
      expect([...storage.objects.keys()]).not.toContain(pending);
      expect(storage.objects.has(liveKey)).toBe(true);
      expect(storage.objects.get(untracked)).toEqual(priorArchive);
      expect(storage.objects.get(otherKey)).toEqual(Buffer.from('different store'));
    } finally {
      storage.pageSize = Number.POSITIVE_INFINITY;
      storage.objects.delete(otherKey);
      storage.objects.delete(untracked);
    }
  });

  it('keeps recovery evidence when an acknowledged put is still invisible after erasure', async () => {
    const chatId = randomUUID();
    const contactId = await conversation(fixture.a, chatId);
    await message(fixture.a, chatId, 'Synthetic erased message', '2015-11-03T04:00:00Z');
    const key = messageArchiveKey(fixture.a, { conversationId: chatId, month: '2015-11' });
    const pendingPrefix = `stores/${fixture.a}/archive/pending/2015-11/`;
    let delayed: Uint8Array | undefined;
    storage.beforeWrite = async (written) => {
      if (written === key) await eraseChat(contactId, chatId);
    };
    storage.afterWrite = async (written) => {
      if (written !== key) return;
      delayed = storage.objects.get(key);
      storage.objects.delete(key);
    };

    try {
      await service.archiveExpired(fixture.a);
    } finally {
      storage.beforeWrite = undefined;
      storage.afterWrite = undefined;
    }
    const pending = [...storage.objects.keys()].filter((entry) => entry.startsWith(pendingPrefix));
    expect(pending).toHaveLength(1);
    if (!delayed) throw new Error('Expected the acknowledged upload to arrive later');

    storage.objects.set(key, delayed);
    await makeService().archiveExpired(fixture.a);
    expect(storage.objects.has(key)).toBe(false);
    expect([...storage.objects.keys()].filter((entry) => entry.startsWith(pendingPrefix))).toEqual(
      [],
    );
  });

  it('retains recovery evidence when cleanup cannot list the confirmed archive', async () => {
    const chatId = randomUUID();
    const contactId = await conversation(fixture.a, chatId);
    await message(fixture.a, chatId, 'Synthetic erased message', '2015-12-03T04:00:00Z');
    const key = messageArchiveKey(fixture.a, { conversationId: chatId, month: '2015-12' });
    const prefix = `stores/${fixture.a}/archive/pending/2015-12/`;
    storage.beforeWrite = async (written) => {
      if (written === key) await eraseChat(contactId, chatId);
    };
    storage.hiddenFromList.add(key);
    try {
      await expect(service.archiveExpired(fixture.a)).rejects.toMatchObject({
        code: 'MESSAGE_ARCHIVE_INCOMPLETE',
      });
      expect(storage.objects.has(key)).toBe(true);
      expect([...storage.objects.keys()].filter((entry) => entry.startsWith(prefix))).toHaveLength(
        1,
      );
    } finally {
      storage.beforeWrite = undefined;
      storage.hiddenFromList.delete(key);
    }

    // The month scan can see the archive even if the attachment sweep cannot.
    storage.beforeList = (listed) => {
      if (listed === `stores/${fixture.a}/archive/messages/`) storage.hiddenFromList.add(key);
    };
    try {
      await expect(makeService().archiveExpired(fixture.a)).rejects.toMatchObject({
        code: 'MESSAGE_ARCHIVE_INCOMPLETE',
      });
      expect(storage.objects.has(key)).toBe(true);
      expect([...storage.objects.keys()].some((entry) => entry.startsWith(prefix))).toBe(true);
    } finally {
      storage.beforeList = undefined;
      storage.hiddenFromList.delete(key);
    }

    await makeService().archiveExpired(fixture.a);
    expect(storage.objects.has(key)).toBe(false);
    expect([...storage.objects.keys()].some((entry) => entry.startsWith(prefix))).toBe(false);
  });

  it('reconciles later archive months when one pending month needs a retry', async () => {
    const delayed = new Map<string, Uint8Array>();
    const eraseByKey = new Map<string, () => Promise<void>>();
    const groups = [
      { conversationId: randomUUID(), month: '2016-01' },
      { conversationId: randomUUID(), month: '2016-02' },
    ] as const;
    for (const group of groups) {
      const { conversationId, month } = group;
      const contactId = await conversation(fixture.a, conversationId);
      await message(fixture.a, conversationId, 'Synthetic erased message', `${month}-03T04:00:00Z`);
      const key = messageArchiveKey(fixture.a, group);
      eraseByKey.set(key, () => eraseChat(contactId, conversationId));
    }
    storage.beforeWrite = async (key) => {
      await eraseByKey.get(key)?.();
    };
    storage.afterWrite = async (key) => {
      if (!eraseByKey.has(key)) return;
      const body = storage.objects.get(key);
      if (!body) throw new Error('Expected the acknowledged upload');
      delayed.set(key, body);
      storage.objects.delete(key);
    };
    try {
      await service.archiveExpired(fixture.a);
    } finally {
      storage.beforeWrite = undefined;
      storage.afterWrite = undefined;
    }
    expect(delayed.size).toBe(2);
    for (const [key, body] of delayed) storage.objects.set(key, body);

    storage.beforeList = (prefix) => {
      if (prefix === `stores/${fixture.a}/archive/messages/2016-01/`) {
        throw new Error('Could not list the first archive month');
      }
    };
    const firstKey = messageArchiveKey(fixture.a, groups[0]);
    const laterKey = messageArchiveKey(fixture.a, groups[1]);
    try {
      await expect(makeService().archiveExpired(fixture.a)).rejects.toThrow(
        'Could not list the first archive month',
      );
      expect(storage.objects.has(firstKey)).toBe(true);
      expect(storage.objects.has(laterKey)).toBe(false);
    } finally {
      storage.beforeList = undefined;
    }

    await makeService().archiveExpired(fixture.a);
    expect(storage.objects.has(firstKey)).toBe(false);
  });

  it('recovers attachments after rows were archived and the pending marker was left behind', async () => {
    const chatId = randomUUID();
    const contactId = await conversation(fixture.a, chatId);
    await message(fixture.a, chatId, 'Synthetic attachment', '2015-10-03T04:00:00Z');
    const key = messageArchiveKey(fixture.a, { conversationId: chatId, month: '2015-10' });
    const attachment = `stores/${fixture.a}/messages/${randomUUID()}.png`;
    const pending = `stores/${fixture.a}/archive/pending/2015-10/`;
    const attachments = JSON.stringify([{ objectKey: attachment }]);
    await owner.query('update messages set attachments = $2::jsonb where conversation_id = $1', [
      chatId,
      attachments,
    ]);
    storage.objects.set(attachment, Buffer.from('fixture attachment'));
    storage.beforeDelete = (objectKey) => {
      if (objectKey.startsWith(pending)) throw new Error('Could not remove archive checkpoint');
    };

    try {
      await expect(service.archiveExpired(fixture.a)).rejects.toThrow(
        'Could not remove archive checkpoint',
      );
      expect(storage.objects.has(key)).toBe(true);
    } finally {
      storage.beforeDelete = undefined;
    }
    expect(await eraseDatabaseChat(contactId, chatId)).toEqual([]);

    await makeService().archiveExpired(fixture.a);
    expect(storage.objects.has(key)).toBe(false);
    expect(storage.objects.has(attachment)).toBe(false);
  });
});
