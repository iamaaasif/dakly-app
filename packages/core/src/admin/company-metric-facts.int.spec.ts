import { randomUUID } from 'node:crypto';

import { afterAll, describe, expect, it } from 'vitest';

import { createDatabase } from '@dakly/db/client';

const owner = createDatabase(process.env.DATABASE_ADMIN_URL!);
const app = createDatabase(process.env.DATABASE_URL!);

afterAll(async () => {
  await Promise.all([owner.pool.end(), app.pool.end()]);
});

describe('company metric facts', () => {
  it('retains billing state and the last scheduled trial end after a transition', async () => {
    const db = await owner.pool.connect();
    try {
      await db.query('begin');
      const shopId = randomUUID();
      await db.query('insert into stores(id,name) values ($1,$2)', [shopId, 'রিনার দোকান']);
      await db.query(
        `insert into subscriptions(id,store_id,plan_id,status,current_period_price_poisha,
          current_period_start,current_period_end,trial_ends_at)
         select gen_random_uuid(), $1, id, 'trialing', 12000, now(), now()+interval '3 days', now()+interval '3 days'
         from plans where code = 'starter'`,
        [shopId],
      );
      await db.query(
        "update subscriptions set trial_ends_at=trial_ends_at + interval '7 days' where store_id=$1",
        [shopId],
      );
      await db.query(
        'update subscriptions set updated_at=now(), renewal_attempts=1 where store_id=$1',
        [shopId],
      );
      await db.query(
        "update subscriptions set status='active', trial_ends_at=null where store_id=$1",
        [shopId],
      );

      const facts = await db.query(
        `select status, (trial_ends_at - transaction_timestamp())::text as duration
         from company_subscription_history where store_id=$1 order by recorded_at, id`,
        [shopId],
      );
      expect(facts.rows).toEqual([
        { status: 'trialing', duration: '3 days' },
        { status: 'trialing', duration: '10 days' },
        { status: 'active', duration: null },
      ]);
      await db.query('set local role dakly_app');
      expect((await db.query('select id from company_subscription_history')).rows).toEqual([]);
      await db.query("select set_config('app.store_id',$1,true)", [shopId]);
      expect((await db.query('select id from company_subscription_history')).rowCount).toBe(3);
      await expect(db.query('delete from company_subscription_history')).rejects.toMatchObject({
        code: '42501',
      });
    } finally {
      await db.query('rollback');
      db.release();
    }
  });

  it('retains only qualifying first activation timestamps after source rows are deleted', async () => {
    const db = await owner.pool.connect();
    try {
      await db.query('begin');
      const [shopId, oldShopId, connection, contact, chat, queued, identity] = Array.from(
        { length: 7 },
        () => randomUUID(),
      );
      await db.query(
        `insert into stores(id,name,created_at) values
         ($1,'রিনার দোকান',now()), ($2,'পুরাতন দোকান',public.company_metrics_coverage_start() - interval '1 second')`,
        [shopId, oldShopId],
      );
      await db.query(
        `insert into channel_connections(id,store_id,kind,external_account_id,display_name,connected_at) values
         ($1::uuid,$2,'facebook_page',$1::uuid::text,'Rina',now() + interval '1 day'),
         (gen_random_uuid(),$3::uuid,'facebook_page',$3::uuid::text,'Old shop',now())`,
        [connection, shopId, oldShopId],
      );
      await db.query(
        "insert into contacts(id,store_id,source,kind) values($1,$2,'messenger','chat_only')",
        [contact, shopId],
      );
      await db.query(
        "insert into conversations(id,store_id,contact_id,channel_connection_id,channel) values($1,$2,$3,$4,'messenger')",
        [chat, shopId, contact, connection],
      );
      await db.query(
        "insert into contact_identities(id,store_id,contact_id,channel_connection_id,channel,external_id) values($1::uuid,$2,$3,$4,'messenger',$1::uuid::text)",
        [identity, shopId, contact, connection],
      );
      await db.query(
        `insert into messages(id,store_id,conversation_id,direction,author_type,kind,status,sent_at,created_at,sender_identity_id) values
         ($1,$2,$3,'out','ai','text','queued',null,now() + interval '1 day',null),
         (gen_random_uuid(),$2,$3,'out','system','system','sent',now(),now(),null),
         (gen_random_uuid(),$2,$3,'in','customer','text','received',now(),now() + interval '15 days',$4)`,
        [queued, shopId, chat, identity],
      );
      const facts = () =>
        db.query(
          `select store_id, (first_connected_at - transaction_timestamp())::text as connected,
          (first_chat_at - transaction_timestamp())::text as chat
         from company_shop_activation where store_id in ($1,$2)`,
          [shopId, oldShopId],
        );
      expect((await facts()).rows).toEqual([{ store_id: shopId, connected: '1 day', chat: null }]);

      await db.query(
        "update messages set status='sent', sent_at=now() + interval '2 days' where id=$1",
        [queued],
      );
      await db.query("update channel_connections set status='disconnected' where id=$1", [
        connection,
      ]);
      await db.query('delete from messages where store_id=$1', [shopId]);
      await db.query("update stores set status='closing', delete_after=now() where id=$1", [
        shopId,
      ]);
      await db.query('select public.purge_closed_store($1)', [shopId]);
      expect((await facts()).rows).toEqual([
        { store_id: shopId, connected: '1 day', chat: '2 days' },
      ]);
    } finally {
      await db.query('rollback');
      db.release();
    }
  });

  it('uses measured state and hides an immature or uncovered cohort', async () => {
    const db = await owner.pool.connect();
    try {
      await db.query('begin');
      await db.query(
        "update platform_daily_metrics set updated_at='2040-01-15T18:00:00Z' where metric='company_metrics_coverage'",
      );
      const [paid, trial] = [randomUUID(), randomUUID()];
      await db.query(
        "insert into stores(id,name,created_at) values ($1,'রিনা','2040-02-05'), ($2,'করিম','2040-02-10')",
        [paid, trial],
      );
      await db.query(
        `insert into company_subscription_history(store_id,recorded_at,status,billing_cycle,period_start,period_end,period_price_poisha,trial_ends_at) values
         ($1,'2040-02-06','active','monthly','2040-02-06','2040-03-06',12000,null),
         ($1,'2040-03-03','read_only','monthly','2040-02-06','2040-03-06',12000,null),
         ($2,'2040-02-10','trialing','monthly','2040-02-10','2040-02-25',12000,'2040-02-25'),
         ($2,'2040-02-25','trialing','monthly','2040-02-10','2040-03-25',12000,'2040-03-25')`,
        [paid, trial],
      );
      await db.query(
        `insert into invoices(id,store_id,number,financial_year,lines,bill_to,subtotal_poisha,
         vat_rate_basis_points,vat_poisha,total_poisha,status,paid_at,purchase_kind,period_start,period_end)
         values(gen_random_uuid(),$1,$1::uuid::text,'2039-40','[]','{}',12000,0,0,12000,'paid',
         '2040-02-06','subscription','2040-02-06','2040-03-06')`,
        [paid],
      );
      await db.query("insert into company_shop_activation values ($1,'2040-02-06','2040-02-07')", [
        paid,
      ]);
      await db.query('set local role dakly_app');
      const report = (from: string, until: string, now: string, billing = true) =>
        db.query('select * from public.admin_measured_company_month($1,$2,$3,$4)', [
          from,
          until,
          now,
          billing,
        ]);
      expect((await report('2040-01-01', '2040-01-13', '2040-03-16')).rows[0]).toMatchObject({
        paying_shops: null,
        active_trials: null,
        mrr_poisha: null,
        activated_shops: null,
        trial_ends: null,
      });
      expect((await report('2040-02-01', '2040-03-01', '2040-03-04')).rows[0]).toMatchObject({
        paying_shops: '1',
        active_trials: '1',
        mrr_poisha: '12000',
        activated_shops: null,
        trial_ends: null,
        churned_shops: null,
      });
      expect((await report('2040-02-01', '2040-03-01', '2040-03-16')).rows[0]).toMatchObject({
        paying_shops: '1',
        active_trials: '1',
        mrr_poisha: '12000',
        activated_shops: '1',
        activation_sign_ups: '2',
        trial_ends: '0',
        trial_conversions: '0',
        churned_shops: null,
      });
      expect((await report('2040-02-01', '2040-03-01', '2040-03-16', false)).rows[0]).toMatchObject(
        {
          paying_shops: null,
          active_trials: null,
          mrr_poisha: null,
          activated_shops: null,
          trial_ends: null,
          churned_shops: null,
        },
      );
    } finally {
      await db.query('rollback');
      db.release();
    }
  });

  it('excludes Free transitions within the renewal grace window and credits first paid trial conversion', async () => {
    const db = await owner.pool.connect();
    try {
      await db.query('begin');
      await db.query(
        "update platform_daily_metrics set updated_at='2040-01-15' where metric='company_metrics_coverage'",
      );
      const shops = Array.from({ length: 20 }, () => randomUUID());
      const trial = randomUUID();
      await db.query(
        "insert into stores(id,name,created_at) select shop_id,'রিনার দোকান','2040-02-01' from unnest($1::uuid[]) shop_id",
        [[...shops, trial]],
      );
      await db.query(
        `insert into company_subscription_history(store_id,recorded_at,status,billing_cycle,period_start,period_end,period_price_poisha)
         select shop_id,'2040-02-05','active','monthly','2040-02-05','2040-03-01',12000
         from unnest($1::uuid[]) shop_id`,
        [shops],
      );
      await db.query(
        `insert into company_subscription_history(store_id,recorded_at,status,billing_cycle,period_start,period_end,period_price_poisha,trial_ends_at) values
         ($1,'2040-03-02','read_only','monthly','2040-02-05','2040-03-01',12000,null),
         ($2,'2040-04-07','active','monthly','2040-04-07','2040-05-07',12000,null),
         ($3,'2040-03-03','active','monthly','2040-03-03','2040-04-03',0,null),
         ($4,'2040-03-03','trialing','monthly','2040-03-03','2040-03-30',12000,'2040-03-30'),
         ($4,'2040-04-06','active','monthly','2040-04-06','2040-05-06',12000,null),
         ($5,'2040-04-07','active','monthly','2040-04-06','2040-05-06',0,null),
         ($6,'2040-04-01T04:00:00Z','active','monthly','2040-04-01','2040-05-01',0,null),
         ($7,'2040-04-08','active','monthly','2040-04-08','2040-05-08',0,null)`,
        [shops[0], shops[1], shops[2], trial, shops[3], shops[4], shops[5]],
      );
      await db.query(
        `insert into invoices(id,store_id,number,financial_year,lines,bill_to,subtotal_poisha,vat_rate_basis_points,
          vat_poisha,total_poisha,status,paid_at,purchase_kind,period_start,period_end)
         select gen_random_uuid(),shop_id,gen_random_uuid()::text,'2039-40','[]','{}',12000,0,0,12000,'paid',
          starts,'subscription',starts,ends
         from unnest($1::uuid[], $2::timestamptz[], $3::timestamptz[]) as receipt(shop_id,starts,ends)`,
        [
          [...shops, shops[1], trial],
          [...shops.map(() => '2040-02-05'), '2040-04-07', '2040-04-06'],
          [...shops.map(() => '2040-03-15'), '2040-05-07', '2040-05-06'],
        ],
      );
      const early = await db.query(
        "select * from public.admin_measured_company_month('2040-03-01','2040-04-01','2040-04-04',true)",
      );
      expect(early.rows[0]).toMatchObject({ churned_shops: null, trial_ends: null });
      const closed = await db.query(
        "select * from public.admin_measured_company_month('2040-03-01','2040-04-01','2040-04-15',true)",
      );
      expect(closed.rows[0]).toMatchObject({
        starting_paying_shops: '20',
        churned_shops: '16',
        trial_ends: '1',
        trial_conversions: '1',
      });
    } finally {
      await db.query('rollback');
      db.release();
    }
  });
});
