import { randomUUID } from 'node:crypto';

import type { createDatabase } from '@dakly/db/client';

type Pool = ReturnType<typeof createDatabase>['pool'];

export async function seedMessengerPage(pool: Pool, storeId: string, pageId: string) {
  await pool.query(
    `insert into channel_connections (id, store_id, kind, external_account_id, display_name)
     values ($1::uuid, $2, 'facebook_page', $1::text, 'Dhaka Threads Page')`,
    [pageId, storeId],
  );
}

export async function seedMessengerRecipient(
  pool: Pool,
  {
    storeId,
    pageId,
    contactId,
    consented,
  }: {
    storeId: string;
    pageId: string;
    contactId: string;
    consented: boolean;
  },
) {
  await pool.query(
    `insert into contact_identities (id, store_id, contact_id, channel_connection_id, channel, external_id)
     values ($1::uuid, $2, $3, $4, 'messenger', $1::text)`,
    [randomUUID(), storeId, contactId, pageId],
  );
  await pool.query(
    `insert into conversations (id, store_id, contact_id, channel_connection_id, channel, last_inbound_at, window_expires_at)
     values (gen_random_uuid(), $1, $2, $3, 'messenger', now(), now() + interval '24 hours')`,
    [storeId, contactId, pageId],
  );
  if (consented)
    await pool.query(
      `insert into consents (id, store_id, contact_id, channel, status, source)
       values (gen_random_uuid(), $1, $2, 'messenger', 'granted', 'checkout')`,
      [storeId, contactId],
    );
}
