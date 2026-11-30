import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createDatabase } from '@dakly/db/client';
import { consents, contacts } from '@dakly/db/schema/contacts';
import { stores } from '@dakly/db/schema/stores';

import { TenantDatabase } from '../platform/database/tenant-database';
import { ContactListRepository } from './contact-list.repository';

describe('ContactListRepository consentedCounts (Postgres)', () => {
  const admin = createDatabase(requireEnv('DATABASE_ADMIN_URL'));
  const app = createDatabase(requireEnv('DATABASE_URL'));
  const repository = new ContactListRepository(new TenantDatabase(app.db));
  let storeId: string;
  let otherStoreId: string;

  const addContact = async (
    store: string,
    name: string,
    extra: Partial<typeof contacts.$inferInsert> = {},
  ) => {
    const [row] = await admin.db
      .insert(contacts)
      .values({ storeId: store, name, kind: 'customer', source: 'manual', ...extra })
      .returning({ id: contacts.id });
    return row!.id;
  };
  const record = (
    store: string,
    contactId: string,
    channel: 'sms' | 'whatsapp',
    status: 'granted' | 'withdrawn',
    capturedAt: Date,
  ) =>
    admin.db
      .insert(consents)
      .values({ storeId: store, contactId, channel, status, source: 'manual', capturedAt });

  beforeAll(async () => {
    const created = await admin.db
      .insert(stores)
      .values([{ name: 'Reach shop' }, { name: 'Other reach shop' }])
      .returning({ id: stores.id });
    storeId = created[0]!.id;
    otherStoreId = created[1]!.id;
    const earlier = new Date('2026-01-01T00:00:00Z');
    const later = new Date('2026-02-01T00:00:00Z');

    const agreed = await addContact(storeId, 'Agreed');
    await record(storeId, agreed, 'sms', 'granted', earlier);
    await record(storeId, agreed, 'whatsapp', 'granted', earlier);
    const withdrew = await addContact(storeId, 'Withdrew');
    await record(storeId, withdrew, 'sms', 'granted', earlier);
    await record(storeId, withdrew, 'sms', 'withdrawn', later);
    const blocked = await addContact(storeId, 'Blocked', { isBlocked: true });
    await record(storeId, blocked, 'sms', 'granted', earlier);
    const deleted = await addContact(storeId, 'Deleted', { deletedAt: later });
    await record(storeId, deleted, 'sms', 'granted', earlier);
    const stranger = await addContact(otherStoreId, 'Stranger');
    await record(otherStoreId, stranger, 'sms', 'granted', earlier);
  });

  afterAll(async () => {
    for (const table of ['consents', 'contacts'])
      await admin.db.execute(
        sql`delete from ${sql.raw(table)} where store_id in (${storeId}, ${otherStoreId})`,
      );
    await admin.db.execute(sql`delete from stores where id in (${storeId}, ${otherStoreId})`);
    await Promise.all([admin.pool.end(), app.pool.end()]);
  });

  it('counts people whose latest answer is granted, never blocked or deleted ones', async () => {
    expect(await repository.consentedCounts(storeId)).toEqual({
      whatsapp: 1,
      sms: 1,
      messenger: 0,
      instagram: 0,
      email: 0,
    });
  });
});

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required for integration tests`);
  return value;
}
