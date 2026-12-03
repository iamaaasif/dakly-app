import { randomUUID } from 'node:crypto';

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

  function publishErasure(contactId: string) {
    return outbox.publishAll([
      { type: 'contact.deleted', storeId, occurredAt, payload: { contactId } },
      {
        type: 'contact.erased',
        storeId,
        occurredAt,
        payload: { contactId, conversationIds: [], attachmentKeys: [] },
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
});
