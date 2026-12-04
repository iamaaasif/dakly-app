import { randomUUID } from 'node:crypto';

import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createDatabase } from '@dakly/db/client';

import { StoreTransaction } from '../database/store-transaction';
import { TenantDatabase } from '../database/tenant-database';
import { OutboxRepository } from './outbox.repository';
import { OutboxService } from './outbox.service';

describe('contact tag event erasure (Postgres)', () => {
  const admin = createDatabase(process.env.DATABASE_ADMIN_URL!);
  const app = createDatabase(process.env.DATABASE_URL!);
  const tenant = new TenantDatabase(app.db);
  const transaction = new StoreTransaction(tenant);
  const outbox = new OutboxService(new OutboxRepository(app.db, tenant), transaction);
  const storeId = randomUUID();
  const otherStoreId = randomUUID();
  const tag = 'Call 01700000001';
  const occurredAt = '2026-11-20T10:00:00.000Z';

  beforeAll(async () => {
    await admin.pool.query('insert into stores (id, name) values ($1, $2)', [
      storeId,
      'Erasure fixture store',
    ]);
  });

  afterAll(async () => {
    try {
      await admin.pool.query('delete from outbox_events where store_id in ($1, $2)', [
        storeId,
        otherStoreId,
      ]);
      await admin.pool.query('delete from conversations where store_id = $1', [storeId]);
      await admin.pool.query('delete from channel_connections where store_id = $1', [storeId]);
      await admin.pool.query('delete from contacts where store_id = $1', [storeId]);
      await admin.pool.query('delete from stores where id = $1', [storeId]);
    } finally {
      await Promise.all([admin.pool.end(), app.pool.end()]);
    }
  });

  async function event(store: string, type: string, payload: object, published = true) {
    const id = randomUUID();
    await admin.pool.query(
      `insert into outbox_events (id, store_id, type, payload, occurred_at, claimed_at, published_at, attempts)
       values ($1, $2, $3, $4, $5::timestamptz, $5, case when $6 then $5 else null end, 2)`,
      [id, store, type, payload, occurredAt, published],
    );
    return id;
  }

  async function row(id: string) {
    const { rows } = await admin.pool.query(
      `select id, store_id, type, payload, occurred_at, claimed_at, published_at, attempts
       from outbox_events where id = $1`,
      [id],
    );
    expect(rows).toHaveLength(1);
    return rows[0];
  }

  function publishErasure(contactId: string, conversationIds: string[] = []) {
    return outbox.publishAll([
      { type: 'contact.deleted', storeId, occurredAt, payload: { contactId } },
      {
        type: 'contact.erased',
        storeId,
        occurredAt,
        payload: { contactId, conversationIds, attachmentKeys: [] },
      },
    ]);
  }

  it('redacts the exact contact in published, claimed and parked rows and closes replay', async () => {
    const contactId = randomUUID();
    const payload = { contactId, tag };
    const target = await event(storeId, 'contact.tag_added', payload);
    const pending = [
      await event(storeId, 'contact.tag_added', payload, false),
      await event(storeId, 'contact.tag_added', payload, false),
      await event(storeId, 'contact.tag_added', payload, false),
    ];
    await admin.pool.query('update outbox_events set attempts = 10 where id = $1', [pending[1]]);
    await admin.pool.query(
      'update outbox_events set claimed_at = null, attempts = 0 where id = $1',
      [pending[2]],
    );
    const controls = [
      await event(storeId, 'contact.tag_added', { contactId: randomUUID(), tag }, false),
      await event(otherStoreId, 'contact.tag_added', payload, false),
      await event(storeId, 'message.postback_received', { contactId, postback: tag }),
      await event(storeId, 'contact.birthday', { contactId, day: '2026-11-20' }),
    ];
    const previous = await row(target);
    const untouched = await Promise.all(controls.map(row));
    const pendingBefore = await Promise.all(pending.map(row));

    await app.pool.query('select public.redact_published_contact_tags($1::uuid[])', [[contactId]]);
    expect(await row(target)).toEqual(previous);

    await transaction.run(storeId, () => publishErasure(contactId));
    expect(await row(target)).toEqual({ ...previous, payload: { contactId } });
    expect(await Promise.all(controls.map(row))).toEqual(untouched);
    const retired = await Promise.all(pending.map(row));
    expect(retired).toEqual(
      pendingBefore.map((event) => ({
        ...event,
        payload: { contactId },
        published_at: expect.any(Date),
      })),
    );

    await transaction.run(storeId, () => publishErasure(contactId));
    expect(await row(target)).toEqual({ ...previous, payload: { contactId } });
    expect(await Promise.all(pending.map(row))).toEqual(retired);
    await admin.pool.query(
      'update outbox_events set attempts = 0, claimed_at = null where id = $1',
      [pending[1]],
    );
    const claimed = await new OutboxRepository(app.db, tenant).claim(100);
    expect(claimed.some(({ id }) => pending.includes(id))).toBe(false);
  });

  it('keeps a present contact’s tag and rolls redaction back with the erasure', async () => {
    const contactId = randomUUID();
    await admin.pool.query(
      `insert into contacts (id, store_id, source, kind, deleted_at)
       values ($1, $2, 'manual', 'customer', now())`,
      [contactId, storeId],
    );
    const retained = await event(storeId, 'contact.tag_added', { contactId, tag });
    await transaction.run(storeId, () => publishErasure(contactId));
    expect((await row(retained)).payload).toEqual({ contactId, tag });

    const removedContact = randomUUID();
    const target = await event(storeId, 'contact.tag_added', { contactId: removedContact, tag });
    await expect(
      transaction.run(storeId, async () => {
        await publishErasure(removedContact);
        throw new Error('Roll back erasure');
      }),
    ).rejects.toThrow('Roll back erasure');
    expect((await row(target)).payload).toEqual({ contactId: removedContact, tag });
  });

  async function createChat(contactId: string) {
    const connectionId = randomUUID();
    const conversationId = randomUUID();
    await admin.pool.query(
      `insert into channel_connections(id,store_id,kind,external_account_id,display_name,connected_at)
       values($1::uuid,$2,'facebook_page',$1::text,'Page',now())`,
      [connectionId, storeId],
    );
    await admin.pool.query(
      `insert into conversations(id,store_id,contact_id,channel_connection_id,channel)
       values($1,$2,$3,$4,'messenger')`,
      [conversationId, storeId, contactId, connectionId],
    );
    return conversationId;
  }

  async function eraseChatContact(contactId: string, conversationId: string) {
    await transaction.run(storeId, async () => {
      await tenant.inTransaction(storeId, (tx) =>
        tx.execute(sql`delete from conversations where id = ${conversationId}`),
      );
      await tenant.inTransaction(storeId, (tx) =>
        tx.execute(sql`delete from contacts where id = ${contactId}`),
      );
      await publishErasure(contactId, [conversationId]);
    });
  }

  it('retires a pre-merge postback when erasure deletes its chat from the keeper', async () => {
    const sourceContactId = randomUUID();
    const erasedKeeperId = randomUUID();
    await admin.pool.query(
      `insert into contacts (id, store_id, source, kind)
       values ($1, $3, 'manual', 'customer'), ($2, $3, 'manual', 'customer')`,
      [sourceContactId, erasedKeeperId, storeId],
    );
    const conversationId = await createChat(sourceContactId);
    const type = 'message.postback_received';
    const payload = { contactId: sourceContactId, conversationId, postback: 'workflow:private' };
    const target = await event(storeId, type, payload, false);
    const foreign = await event(otherStoreId, type, payload, false);
    const unrelated = { ...payload, conversationId: randomUUID() };
    const otherChat = await event(storeId, type, unrelated, false);

    // Reproduce the ownership changes a merge commits before the keeper's erasure.
    await admin.pool.query('update conversations set contact_id = $1 where id = $2', [
      erasedKeeperId,
      conversationId,
    ]);
    await admin.pool.query('update contacts set deleted_at = now() where id = $1', [
      sourceContactId,
    ]);
    await eraseChatContact(erasedKeeperId, conversationId);

    expect((await row(target)).payload).toEqual({ postbackQueueCleanup: true });
    expect((await row(foreign)).payload).toEqual(payload);
    expect((await row(otherChat)).payload).toEqual(unrelated);
  });

  it('resolves either active envelope and ignores it after expiry and exact erasure', async () => {
    const contactId = randomUUID();
    await admin.pool.query(
      "insert into contacts(id,store_id,source,kind) values ($1,$2,'manual','customer')",
      [contactId, storeId],
    );
    const conversationId = await createChat(contactId);
    const type = 'message.postback_received' as const;
    const payload = { conversationId, contactId, postback: 'card:human', channel: 'messenger' };
    const id = await event(storeId, type, payload, false);
    const reference = { id, storeId, type };
    const legacy = {
      ...reference,
      payload: { ...payload, postback: 'stale snapshot' },
      occurredAt,
    };
    const resolved = { ...reference, payload, occurredAt: new Date(occurredAt).toISOString() };
    expect(await outbox.readPostbackJob(legacy)).toEqual(resolved);
    expect(await outbox.readPostbackJob(reference)).toEqual(resolved);
    expect(await outbox.readPostbackJob({ ...reference, storeId: otherStoreId })).toBeUndefined();

    await admin.pool.query(
      "update outbox_events set published_at = now() - interval '8 days' where id = $1",
      [id],
    );
    expect(await outbox.readPostbackJob(legacy)).toBeUndefined();
    expect(await outbox.readPostbackJob(reference)).toBeUndefined();

    await eraseChatContact(contactId, conversationId);
    expect(await outbox.readPostbackJob(legacy)).toBeUndefined();
    expect(await outbox.readPostbackJob(reference)).toBeUndefined();
    expect((await row(id)).payload).toEqual({ postbackQueueCleanup: true });
  });
});
