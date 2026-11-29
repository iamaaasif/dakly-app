import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createDatabase } from '@dakly/db/client';

import { OwnerIsolationFixture } from '../../test/owner-isolation-fixture';
import { StorePurgeRepository } from './store-purge.repository';

describe('store purge (Postgres)', () => {
  const fixture = new OwnerIsolationFixture();
  const owner = fixture.connection.pool;
  const app = createDatabase(process.env.DATABASE_URL!);
  const repository = new StorePurgeRepository(app.db);
  const contactId = randomUUID();
  const orderId = randomUUID();
  const intentId = randomUUID();
  const count = async (table: string, storeId = fixture.a) =>
    (await owner.query(`select count(*)::int as n from ${table} where store_id = $1`, [storeId]))
      .rows[0].n as number;

  beforeAll(async () => {
    await fixture.setup();
    await owner.query(
      `insert into contacts (id,store_id,name,phone,source,kind)
       values ($1,$2,'রিনা','01710000001','manual','customer')`,
      [contactId, fixture.a],
    );
    await owner.query(
      `insert into contacts (id,store_id,name,phone,source,kind)
       values (gen_random_uuid(),$1,'করিম','01710000002','manual','customer')`,
      [fixture.b],
    );
    await owner.query(
      `insert into consents (id,store_id,contact_id,channel,status,source)
       values (gen_random_uuid(),$1,$2,'sms','granted','manual')`,
      [fixture.a, contactId],
    );
    await owner.query(
      `insert into orders(id,store_id,number,buyer_contact_id,source,created_by_type,
         stage,recipient_name,recipient_phone,recipient_address,recipient_district,
         items_subtotal_poisha,order_discount_poisha,delivery_charge_poisha,cod_amount_poisha,
         payment_status)
       values ($1,$2,1,$3,'manual','user','delivered','রিনা','01710000001','Mirpur','Dhaka',
         10000,0,0,10000,'cod_pending')`,
      [orderId, fixture.a, contactId],
    );
    await owner.query(
      `insert into payment_intents (id, store_id, flow, purpose, gateway, order_id, amount_poisha,
         merchant_reference, expires_at)
       values ($1,$2,'shop','order_full','manual',$3,10000,$4, now() + interval '1 day')`,
      [intentId, fixture.a, orderId, randomUUID()],
    );
  });

  afterAll(async () => {
    await app.pool.end();
    await owner.query('delete from payment_intents where store_id = $1', [fixture.a]);
    await owner.query('delete from orders where store_id = $1', [fixture.a]);
    await fixture.close();
  });

  it('lists nothing and refuses a purge while the store is active or inside its 30 days', async () => {
    expect(await repository.due(10)).not.toContain(fixture.a);
    await expect(repository.purge(fixture.a)).rejects.toThrow();
    await owner.query(
      "update stores set status = 'closing', delete_after = now() + interval '1 day' where id = $1",
      [fixture.a],
    );
    expect(await repository.due(10)).not.toContain(fixture.a);
    await expect(repository.purge(fixture.a)).rejects.toThrow();
    expect(await count('contacts')).toBe(1);
  });

  it('deletes the shop data after 30 days, keeps the payment record and blanks the store', async () => {
    await owner.query(
      "update stores set delete_after = now() - interval '1 minute' where id = $1",
      [fixture.a],
    );
    expect(await repository.due(10)).toContain(fixture.a);

    await repository.purge(fixture.a);

    expect(await count('contacts')).toBe(0);
    expect(await count('orders')).toBe(0);
    expect(await count('consents')).toBe(0);
    expect(await count('memberships')).toBe(0);
    const intent = (
      await owner.query('select order_id from payment_intents where id = $1', [intentId])
    ).rows[0];
    expect(intent).toEqual({ order_id: null });
    const store = (
      await owner.query('select name, purged_at is not null as purged from stores where id = $1', [
        fixture.a,
      ])
    ).rows[0];
    expect(store).toEqual({ name: 'Closed store', purged: true });
    expect(await repository.due(10)).not.toContain(fixture.a);
    expect(await count('contacts', fixture.b)).toBe(1);
  });
});
