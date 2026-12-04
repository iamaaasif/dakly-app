import 'reflect-metadata';
import { randomUUID } from 'node:crypto';

import { BullModule, getQueueToken } from '@nestjs/bullmq';
import { Module, type INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { Worker, type Queue } from 'bullmq';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { OwnerIsolationFixture } from '../../test/owner-isolation-fixture';
import { ContactsService } from '../contacts/contacts.service';
import { LinksService } from '../links/links.service';
import { Clock } from '../platform/clock';
import { loadEnv } from '../platform/config/env';
import { DatabaseModule } from '../platform/database/database.module';
import { QUEUES } from '../platform/queue/queues';
import { toRedisConnection } from '../platform/queue/redis-connection';
import { StoresService } from '../stores/stores.service';
import { AnalyticsReportsModule } from './analytics-reports.module';
import { AnalyticsSummariesService } from './analytics-summaries.service';
import { AnalyticsModule } from './analytics.module';
import { AnalyticsService } from './analytics.service';
import { AttributionRebuildService } from './attribution-rebuild.service';
import { AttributeOrderCreated } from './jobs/attribute-order-created.job';
import { BuildOrderSummaryJob } from './jobs/build-order-summary.job';
import { ContinueAttributionRebuild } from './jobs/continue-attribution-rebuild.job';
import { OnAttributionWindowChanged } from './jobs/on-attribution-window-changed.job';
import { RemoveDeletedBuyer } from './jobs/remove-deleted-buyer.job';
import { SummarizeAttributionCreated } from './jobs/summarize-attribution-created.job';
import { SummarizeAttributionRebuilt } from './jobs/summarize-attribution-rebuilt.job';
import { SummarizeAttributionRemoved } from './jobs/summarize-attribution-removed.job';
import { SummarizeOrderCodCollected } from './jobs/summarize-order-cod-collected.job';
import { SummarizeOrderCreated } from './jobs/summarize-order-created.job';
import { SummarizeOrderStageChanged } from './jobs/summarize-order-stage-changed.job';
import { OrderAttributionEngine } from './order-attribution-engine.service';

class TestModule {}
Module({
  imports: [
    DatabaseModule,
    AnalyticsModule,
    AnalyticsReportsModule,
    BullModule.forRootAsync({
      useFactory: () => {
        const env = loadEnv();
        return {
          connection: toRedisConnection(env.REDIS_URL),
          prefix: `${env.QUEUE_PREFIX}:order-summaries`,
        };
      },
    }),
  ],
})(TestModule);

describe('Daily order summaries', () => {
  const fixture = new OwnerIsolationFixture();
  let app: INestApplicationContext;
  let queue: Queue;
  const now = new Date('2026-11-19T06:00:00Z');
  let number = 1000;
  const ownerAccess = {
    role: 'owner',
    areas: {},
    seeFullPhone: true,
    exportLists: true,
    refund: true,
  } as const;

  beforeAll(async () => {
    await fixture.setup();
    await fixture.connection.pool.query("update stores set time_zone='UTC' where id=$1", [
      fixture.b,
    ]);
    app = await NestFactory.createApplicationContext(TestModule, { logger: false });
    queue = app.get(getQueueToken(QUEUES.sync));
    vi.spyOn(app.get(Clock), 'now').mockReturnValue(now);
  });

  afterAll(async () => {
    await app?.close();
    for (const table of [
      'orders',
      'tracked_links',
      'campaigns',
      'store_daily_metrics',
      'outbox_events',
    ]) {
      await fixture.connection.pool.query(`delete from ${table} where store_id=any($1::uuid[])`, [
        [fixture.a, fixture.b],
      ]);
    }
    await fixture.close();
  });

  async function order(
    storeId: string,
    createdAt: string,
    contactId: string | null = null,
    phone = '01710000005',
  ) {
    const id = randomUUID();
    await fixture.connection.pool.query(
      `insert into orders(id,store_id,number,source,created_by_type,recipient_name,
         recipient_phone,recipient_address,recipient_district,items_subtotal_poisha,
         cod_amount_poisha,created_at,buyer_contact_id)
       values ($1,$2,$3,'manual','user','রিনা',$6,'Mirpur','Dhaka',125000,125000,$4,$5)`,
      [id, storeId, ++number, createdAt, contactId, phone],
    );
    return id;
  }

  async function ordersFor(storeId: string) {
    const { rows } = await fixture.connection.pool.query(
      `select day::text, value, updated_at from store_daily_metrics
       where store_id=$1 and metric='orders' and dimension='' order by day`,
      [storeId],
    );
    return rows;
  }

  async function publishedPost(storeId: string, publishedAt: string) {
    const postId = randomUUID();
    const connectionId = randomUUID();
    const db = fixture.connection.pool;
    await db.query('insert into posts(id,store_id) values($1,$2)', [postId, storeId]);
    await db.query(
      `insert into channel_connections(id,store_id,kind,external_account_id,display_name)
       values($1::uuid,$2,'facebook_page',$1::text,'Page')`,
      [connectionId, storeId],
    );
    await db.query(
      `insert into post_targets(id,store_id,post_id,channel_connection_id,status,published_at)
       values(gen_random_uuid(),$1,$2,$3,'published',$4)`,
      [storeId, postId, connectionId, publishedAt],
    );
    return postId;
  }

  async function postTap(storeId: string, postId: string, buyer: string | null, at: string) {
    const db = fixture.connection.pool;
    const link = randomUUID();
    const visit = randomUUID();
    await db.query(
      `insert into tracked_links(id,store_id,code,source_type,source_id,contact_id,target_url)
       values($1,$2,$3,'post',$4,$5,'https://example.test')`,
      [link, storeId, randomUUID(), postId, buyer],
    );
    await db.query(
      `insert into tracked_link_visits(id,store_id,tracked_link_id,event_key,occurred_at)
       values($1::uuid,$2,$3,$1::text,$4)`,
      [visit, storeId, link, at],
    );
    return visit;
  }

  async function postBuyer(storeId: string, phone: string) {
    const buyer = randomUUID();
    await fixture.connection.pool.query(
      `insert into contacts(id,store_id,name,phone,source,kind)
       values($1,$2,'Buyer',$3,'manual','customer')`,
      [buyer, storeId, phone],
    );
    return buyer;
  }

  it('credits a verified post visit at seven days and excludes older and future visits', async () => {
    const phone = '01710000251';
    const buyer = await postBuyer(fixture.a, phone);
    const post = await publishedPost(fixture.a, '2026-10-10T06:00:00Z');
    const links = app.get(LinksService);
    const [link] = await links.create(
      fixture.a,
      [
        {
          kind: 'redirect',
          sourceType: 'post',
          sourceId: post,
          contactId: buyer,
          targetUrl: 'https://example.test',
        },
      ],
      { kind: 'system' },
    );
    const clock = vi.mocked(app.get(Clock).now);
    try {
      const visitor = { ip: '203.0.113.17', userAgent: undefined };
      clock.mockReturnValue(new Date('2026-10-12T06:00:00Z'));
      await expect(links.redirect(link!.code, visitor)).resolves.toBe('https://example.test');
      clock.mockReturnValue(new Date('2026-10-19T06:00:01Z'));
      await links.redirect(link!.code, visitor);
    } finally {
      clock.mockReturnValue(now);
    }
    const {
      rows: [tap],
    } = await fixture.connection.pool.query<{ id: string }>(
      'select id from tracked_link_visits where tracked_link_id=$1 order by occurred_at limit 1',
      [link!.id],
    );
    const inside = await order(fixture.a, '2026-10-19T06:00:00Z', buyer, phone);
    const outside = await order(fixture.a, '2026-10-19T06:00:00.001Z', buyer, phone);
    const engine = app.get(OrderAttributionEngine);
    await engine.attribute(fixture.a, inside);
    await engine.attribute(fixture.a, outside);
    expect(await fixture.row('orders', inside)).toMatchObject({
      attributed_source_type: 'post',
      attributed_source_id: post,
      attributed_touch_id: tap.id,
      attributed_window_days: 7,
    });
    expect(await fixture.row('orders', outside)).toMatchObject({ attributed_touch_id: null });
  });

  it('gives order credit to a later verified private reply under the seven-day post rule', async () => {
    const storeId = fixture.a;
    const phone = '01710000253';
    const buyer = await postBuyer(storeId, phone);
    const publishedAt = '2026-10-10T06:00:00Z';
    const clickedPost = await publishedPost(storeId, publishedAt);
    const quotedPost = await publishedPost(storeId, publishedAt);
    const commentId = randomUUID();
    const conversationId = randomUUID();
    const db = fixture.connection.pool;
    const {
      rows: [target],
    } = await db.query<{ id: string; channel_connection_id: string }>(
      "update post_targets set external_post_id='quoted-post' where store_id=$1 and post_id=$2 returning id, channel_connection_id",
      [storeId, quotedPost],
    );
    await db.query(
      `insert into conversations(id,store_id,contact_id,channel_connection_id,channel)
       values($1,$2,$3,$4,'messenger')`,
      [conversationId, storeId, buyer, target.channel_connection_id],
    );
    try {
      await db.query(
        `insert into social_comments(id,store_id,channel_connection_id,post_target_id,
          external_post_id,external_comment_id,contact_id,conversation_id,commented_at,
          private_replied_at,private_reply_responded_at)
         values($1::uuid,$2,$3,$4,'quoted-post',$1::text,$5,$6,$7,$7,$8)`,
        [
          commentId,
          storeId,
          target.channel_connection_id,
          target.id,
          buyer,
          conversationId,
          '2026-10-12T06:00:00Z',
          '2026-10-15T06:00:00Z',
        ],
      );
      const tap = await postTap(storeId, clickedPost, buyer, '2026-10-13T06:00:00Z');
      const beforeQuote = await order(storeId, '2026-10-14T06:00:00Z', buyer, phone);
      const atCutoff = await order(storeId, '2026-10-22T06:00:00Z', buyer, phone);
      const afterCutoff = await order(storeId, '2026-10-22T06:00:00.001Z', buyer, phone);
      const engine = app.get(OrderAttributionEngine);
      for (const id of [beforeQuote, atCutoff, afterCutoff]) await engine.attribute(storeId, id);
      expect(await fixture.row('orders', beforeQuote)).toMatchObject({ attributed_touch_id: tap });
      expect(await fixture.row('orders', atCutoff)).toMatchObject({
        attributed_source_id: quotedPost,
        attributed_source_type: 'post',
        attributed_touch_id: commentId,
        attributed_window_days: 7,
      });
      expect(await fixture.row('orders', afterCutoff)).toMatchObject({ attributed_touch_id: null });
    } finally {
      await db.query('delete from social_comments where store_id=$1 and id=$2', [
        storeId,
        commentId,
      ]);
      await db.query('delete from conversations where store_id=$1 and id=$2', [
        storeId,
        conversationId,
      ]);
    }
  });

  it('ignores anonymous taps, taps before publication and taps linked to a foreign post', async () => {
    const phone = '01710000252';
    const buyer = await postBuyer(fixture.a, phone);
    const local = await publishedPost(fixture.a, '2026-10-15T06:00:00Z');
    const foreign = await publishedPost(fixture.b, '2026-10-15T06:00:00Z');
    await postTap(fixture.a, local, null, '2026-10-17T06:00:00Z');
    await postTap(fixture.a, local, buyer, '2026-10-14T06:00:00Z');
    await postTap(fixture.a, foreign, buyer, '2026-10-17T06:00:00Z');
    const id = await order(fixture.a, '2026-10-19T06:00:00Z', buyer, phone);
    await app.get(OrderAttributionEngine).attribute(fixture.a, id);
    expect(await fixture.row('orders', id)).toMatchObject({ attributed_touch_id: null });
  });

  function event(storeId: string, orderId: string) {
    return { id: randomUUID(), storeId, occurredAt: now.toISOString(), payload: { orderId } };
  }

  async function finishOrderDay(storeId: string, day: string) {
    const jobs = await queue.getDelayed();
    const job = jobs.find(({ data }) => data.storeId === storeId && data.day === day);
    await app.get(BuildOrderSummaryJob).handle(job?.data);
    await job?.remove();
  }

  it('attributes only the buyer’s eligible tap before the order and records it once', async () => {
    const buyer = randomUUID();
    const campaign = randomUUID();
    const db = fixture.connection.pool;
    await db.query(
      "insert into contacts(id,store_id,name,phone,source,kind) values($1,$2,'Buyer','01710000005','manual','customer')",
      [buyer, fixture.a],
    );
    await db.query(
      "insert into campaigns(id,store_id,name,channel,content) values($1,$2,'Sale','sms','{}')",
      [campaign, fixture.a],
    );
    await db.query(
      `insert into campaign_recipients(store_id,campaign_id,contact_id,destination_address,status,sent_at,id)
       values($1,$2,$3,'01710000005','sent','2026-11-17T06:00:00Z',$4)`,
      [fixture.a, campaign, buyer, randomUUID()],
    );
    const links = app.get(LinksService);
    const [link] = await links.create(
      fixture.a,
      [
        {
          kind: 'redirect',
          targetUrl: 'https://example.test',
          sourceType: 'campaign',
          sourceId: campaign,
          contactId: buyer,
        },
      ],
      { kind: 'system' },
    );
    const clock = vi.mocked(app.get(Clock).now);
    clock.mockReturnValueOnce(new Date('2026-11-18T06:00:00Z'));
    await links.redirect(link.code, { ip: '2001:db8::11', userAgent: undefined });
    clock.mockReturnValueOnce(new Date('2026-11-20T06:00:00Z'));
    await links.redirect(link.code, { ip: '2001:db8::12', userAgent: undefined });
    const {
      rows: [beforeOrder],
    } = await db.query(
      'select id from tracked_link_visits where tracked_link_id=$1 order by occurred_at limit 1',
      [link.id],
    );
    const id = await order(fixture.a, now.toISOString(), buyer);
    const conflict = await order(fixture.a, now.toISOString(), buyer);
    const gift = await order(fixture.a, now.toISOString(), buyer);
    await db.query(
      "insert into contacts(id,store_id,name,phone,source,kind) values($1,$2,'Recipient','01710000007','manual','customer')",
      [randomUUID(), fixture.a],
    );
    await db.query(
      "update orders set recipient_phone='01710000007',is_recipient_buyer=(id=$2) where id in ($1,$2)",
      [gift, conflict],
    );
    const worker = app.get(AttributeOrderCreated);
    await worker.handle({ ...event(fixture.b, id), type: 'order.created' });
    expect(await fixture.row('orders', id)).toMatchObject({ attributed_touch_id: null });
    for (const orderId of [id, conflict, gift]) {
      await worker.handle({ ...event(fixture.a, orderId), type: 'order.created' });
    }
    expect(await fixture.row('orders', conflict)).toMatchObject({ attributed_touch_id: null });
    for (const orderId of [id, gift]) {
      expect(await fixture.row('orders', orderId)).toMatchObject({
        attributed_touch_id: beforeOrder.id,
        attributed_source_id: campaign,
        attributed_channel: 'sms',
        attributed_amount_poisha: 125000,
        attributed_window_days: 7,
      });
    }
    await db.query("update contacts set phone='01710000008' where id=$1", [buyer]);
    await worker.handle({ ...event(fixture.a, id), type: 'order.created' });
    expect(await fixture.row('orders', id)).toMatchObject({ attributed_touch_id: beforeOrder.id });
    const differentDestination = await order(fixture.a, now.toISOString(), buyer);
    await db.query("update orders set recipient_phone='01710000008' where id=$1", [
      differentDestination,
    ]);
    await worker.handle({ ...event(fixture.a, differentDestination), type: 'order.created' });
    expect(await fixture.row('orders', differentDestination)).toMatchObject({
      attributed_touch_id: null,
    });
    const result = await db.query(
      "select 1 from outbox_events where type='attribution.created' and payload->>'orderId'=$1",
      [id],
    );
    expect(result.rowCount).toBe(1);
  });

  it('credits the workflow behind a tapped send step and excludes failed sends', async () => {
    const [buyer, workflow, version, run, sent, failed] = Array.from({ length: 6 }, () =>
      randomUUID(),
    );
    const db = fixture.connection.pool;
    await db.query(
      "insert into contacts(id,store_id,name,phone,source,kind) values($1,$2,'Buyer','01710000006','manual','customer')",
      [buyer, fixture.a],
    );
    await db.query(
      "insert into automations(id,store_id,name,trigger_type,draft_graph) values($1,$2,'Flow','manual','{}')",
      [workflow, fixture.a],
    );
    await db.query(
      "insert into automation_versions(id,store_id,automation_id,version,graph) values($1,$2,$3,1,'{}')",
      [version, fixture.a, workflow],
    );
    await db.query(
      `insert into automation_runs(id,store_id,automation_id,version_id,contact_id,trigger_key,current_step_key,wake_at)
       values($1,$2,$3,$4,$5,'manual','offer','2026-11-20T06:00:00Z')`,
      [run, fixture.a, workflow, version, buyer],
    );
    await db.query(
      `insert into automation_run_steps
         (id,store_id,run_id,contact_id,step_key,kind,outcome,channel,category,sent_at)
       values ($1,$3,$4,$5,'offer','send','sent','sms','marketing','2026-11-17T06:00:00Z'),
              ($2,$3,$4,$5,'retry','send','failed','sms','marketing','2026-11-17T06:00:00Z')`,
      [sent, failed, fixture.a, run, buyer],
    );
    const [eligibleVisit, failedVisit] = Array.from({ length: 2 }, () => randomUUID());
    for (const [step, visit, at] of [
      [sent, eligibleVisit, '2026-11-18T06:00:00Z'],
      [failed, failedVisit, '2026-11-19T05:00:00Z'],
    ] as const) {
      const link = randomUUID();
      await db.query(
        `insert into tracked_links(id,store_id,code,source_type,source_id,contact_id,target_url)
         values($1,$2,$3,'automation',$4,$5,'https://example.test')`,
        [link, fixture.a, link, step, buyer],
      );
      await db.query(
        'insert into tracked_link_visits(id,store_id,tracked_link_id,event_key,occurred_at) values ($1,$2,$3,$4,$5)',
        [visit, fixture.a, link, visit, at],
      );
    }
    const id = await order(fixture.a, now.toISOString(), buyer);
    await db.query("update orders set recipient_phone='01710000006' where id=$1", [id]);
    await app.get(AttributeOrderCreated).handle({ ...event(fixture.a, id), type: 'order.created' });
    expect(await fixture.row('orders', id)).toMatchObject({
      attributed_touch_id: eligibleVisit,
      attributed_source_type: 'automation',
      attributed_source_id: workflow,
      attributed_channel: 'sms',
    });
  });

  it('rebuilds recent orders using the newest window and exact visits from the oldest day', async () => {
    const buyer = randomUUID();
    const code = randomUUID();
    const campaign = randomUUID();
    const db = fixture.connection.pool;
    await db.query(
      "insert into contacts(id,store_id,name,phone,source,kind) values($1,$2,'Buyer','01710000009','manual','customer')",
      [buyer, fixture.a],
    );
    await db.query(
      "insert into campaigns(id,store_id,name,channel,content) values($1,$2,'Sale','sms','{}')",
      [campaign, fixture.a],
    );
    await db.query(
      `insert into campaign_recipients(id,store_id,campaign_id,contact_id,destination_address,status,sent_at)
       values($1,$2,$3,$4,'01710000009','sent','2025-11-12T06:00:00Z')`,
      [randomUUID(), fixture.a, campaign, buyer],
    );
    // New databases only have partitions from the current month forward.
    await db.query(
      `create table if not exists tracked_link_visits_y2025m11 partition of tracked_link_visits
       for values from ('2025-11-01T00:00:00Z') to ('2025-12-01T00:00:00Z');
       alter table tracked_link_visits_y2025m11 enable row level security;
       revoke all on tracked_link_visits_y2025m11 from dakly_app`,
    );
    const link = randomUUID();
    const visit = randomUUID();
    await db.query(
      `insert into tracked_links(id,store_id,code,source_type,source_id,contact_id,target_url)
       values($1,$2,$3,'campaign',$4,$5,'https://example.test')`,
      [link, fixture.a, code, campaign, buyer],
    );
    await db.query(
      `insert into tracked_link_visits(id,store_id,tracked_link_id,event_key,occurred_at)
       values($1::uuid,$2,$3,$1::uuid::text,'2025-11-12T18:00:00Z')`,
      [visit, fixture.a, link],
    );
    const laterVisit = randomUUID();
    await db.query(
      `insert into tracked_link_visits(id,store_id,tracked_link_id,event_key,occurred_at)
       values($1::uuid,$2,$3,$1::uuid::text,'2025-11-20T05:00:00Z')`,
      [laterVisit, fixture.a, link],
    );
    const inRange = await order(fixture.a, '2025-11-19T18:00:00Z', buyer);
    const outside = await order(fixture.a, '2025-11-19T17:59:59Z', buyer);
    const later = await order(fixture.a, '2025-11-20T18:00:00Z', buyer);
    await db.query("update orders set recipient_phone='01710000009' where id in ($1,$2,$3)", [
      inRange,
      outside,
      later,
    ]);
    const stores = app.get(StoresService);
    const owner = { userId: fixture.userA, access: ownerAccess };
    const rebuild = app.get(AttributionRebuildService);
    await stores.changeAttributionWindow(fixture.a, 3, owner);
    const stale = (await stores.attributionRebuild(fixture.a)).rebuild!.id;
    await stores.changeAttributionWindow(fixture.a, 7, owner);
    const current = (await stores.attributionRebuild(fixture.a)).rebuild!.id;
    await rebuild.runPage(fixture.a, stale, null);
    expect((await stores.attributionRebuild(fixture.a)).rebuild?.id).toBe(current);
    expect(await fixture.row('orders', inRange)).toMatchObject({ attributed_touch_id: null });
    const engine = app.get(OrderAttributionEngine);
    const select = engine.selectForOrders.bind(engine);
    const changeDuringSelection = vi
      .spyOn(engine, 'selectForOrders')
      .mockImplementationOnce(async (...args) => {
        const reference = await select(...args);
        await db.query('update orders set is_recipient_buyer=false where id=$1', [inRange]);
        return reference;
      });
    try {
      await rebuild.runPage(fixture.a, current, null);
    } finally {
      changeDuringSelection.mockRestore();
    }
    await rebuild.runPage(fixture.a, current, null);
    expect(await stores.attributionSettings(fixture.a)).toEqual({
      windowDays: 7,
      rebuilding: false,
      processedOrders: null,
    });
    expect(await fixture.row('orders', inRange)).toMatchObject({ attributed_touch_id: visit });
    expect(await fixture.row('orders', later)).toMatchObject({ attributed_touch_id: laterVisit });
    expect(await fixture.row('orders', outside)).toMatchObject({ attributed_touch_id: null });
    const {
      rows: [refresh],
    } = await db.query(
      `select id, payload from outbox_events where store_id=$1 and type='attribution.orders_rebuilt'
       and payload->'orderIds' @> jsonb_build_array($2::text)`,
      [fixture.a, inRange],
    );
    expect(refresh.payload.orderIds).toContain(inRange);
    await app.get(SummarizeAttributionRebuilt).handle({
      ...refresh,
      type: 'attribution.orders_rebuilt',
      storeId: fixture.a,
      occurredAt: now.toISOString(),
    });

    await finishOrderDay(fixture.a, '2025-11-20');
    for (const job of await queue.getDelayed()) {
      if (job.data.storeId === fixture.a) await job.remove();
    }
    const revenue = await app.get(AnalyticsService).marketingRevenue(fixture.a, {
      from: '2025-11-20',
      through: '2025-11-20',
    });
    expect(revenue.total).toBe(125000n);
    await db.query("delete from store_daily_metrics where store_id=$1 and day='2025-11-20'", [
      fixture.a,
    ]);
  });

  it('commits bounded rebuild progress and resumes past a microsecond cursor', async () => {
    await fixture.connection.pool.query(
      `insert into orders(id,store_id,number,source,created_by_type,recipient_name,
         recipient_phone,recipient_address,recipient_district,items_subtotal_poisha,
         cod_amount_poisha,created_at)
       select gen_random_uuid(),$1,5000+n,'manual','user','Buyer','01710000005','Mirpur','Dhaka',
         100,100,'2026-11-18 06:00:00+00'::timestamptz + n*interval '1 microsecond'
       from generate_series(1,501) n`,
      [fixture.b],
    );
    const stores = app.get(StoresService);
    await stores.changeAttributionWindow(fixture.b, 1, {
      userId: fixture.userB,
      access: ownerAccess,
    });
    const started = (await stores.attributionRebuild(fixture.b)).rebuild!;
    const cursor = { id: randomUUID(), at: '2026-11-18 05:59:59+00' };
    await fixture.connection.pool.query(
      `update stores set settings=jsonb_set(settings,'{attributionRebuild}',$2::jsonb) where id=$1`,
      [fixture.b, JSON.stringify({ ...started, after: cursor, processedOrders: 1500 })],
    );
    const event = {
      id: randomUUID(),
      type: 'attribution.window_changed',
      storeId: fixture.b,
      occurredAt: now.toISOString(),
      payload: { rebuildId: started.id },
    };
    const subscriber = app.get(OnAttributionWindowChanged);
    await subscriber.handle(event);
    expect(await stores.attributionSettings(fixture.b)).toEqual({
      windowDays: 1,
      rebuilding: true,
      processedOrders: 2000,
    });
    expect(await stores.attributionRebuild(fixture.b)).toMatchObject({
      rebuild: { after: { at: expect.stringContaining('06:00:00.0005') } },
    });
    await subscriber.handle(event);
    const { rows } = await fixture.connection.pool.query(
      `select id, payload from outbox_events where store_id=$1
       and type='attribution.rebuild_continued' and payload->>'rebuildId'=$2`,
      [fixture.b, started.id],
    );
    expect(rows).toHaveLength(1);
    const continuation = { ...event, ...rows[0], type: 'attribution.rebuild_continued' };
    await app.get(ContinueAttributionRebuild).handle(continuation);
    await app.get(ContinueAttributionRebuild).handle(continuation);
    expect(await stores.attributionSettings(fixture.b)).toEqual({
      windowDays: 1,
      rebuilding: false,
      processedOrders: null,
    });
  });

  it('removes buyer activity for exactly the contacts deleted in the selected store', async () => {
    const manual = randomUUID();
    const imported = randomUUID();
    const other = randomUUID();
    await fixture.connection.pool.query(
      `insert into contacts(id,store_id,name,source,kind) values
       ($1,$4,'রিনা','manual','customer'),($2,$4,'নাবিলা','import','customer'),
       ($3,$5,'করিম','manual','customer')`,
      [manual, imported, other, fixture.a, fixture.b],
    );
    await fixture.connection.pool.query(
      `insert into store_daily_metrics (store_id,day,metric,dimension,value) values
       ($1,'2026-11-19','buyer_activity',$3,20776),
       ($1,'2026-11-19','buyer_activity',$4,20776),
       ($2,'2026-11-19','buyer_activity',$3,20776)`,
      [fixture.a, fixture.b, manual, imported],
    );
    const contacts = app.get(ContactsService);
    const actor = { kind: 'system' } as const;
    await contacts.remove(fixture.a, manual, actor);
    await contacts.removeAll(fixture.a, [imported, imported, manual, other], actor);
    await expect(contacts.remove(fixture.a, other, actor)).rejects.toMatchObject({
      code: 'CONTACT_NOT_FOUND',
    });
    const { rows } = await fixture.connection.pool.query(
      `select id, payload from outbox_events where store_id=$1 and type='contact.deleted'`,
      [fixture.a],
    );
    expect(rows.map(({ payload }) => payload)).toEqual(
      expect.arrayContaining([{ contactId: manual }, { contactId: imported }]),
    );
    expect(rows).toHaveLength(2);
    const filter = app.get(RemoveDeletedBuyer);
    for (const { id, payload } of [...rows, ...rows]) {
      await filter.handle({
        id,
        payload,
        type: 'contact.deleted',
        storeId: fixture.a,
        occurredAt: now.toISOString(),
      });
    }
    const { rows: remaining } = await fixture.connection.pool.query(
      "select store_id, dimension from store_daily_metrics where dimension=any($1::text[]) and metric='buyer_activity'",
      [[manual, imported]],
    );
    expect(remaining).toEqual([{ store_id: fixture.b, dimension: manual }]);
  });

  it('uses the creation day in each store’s time zone', async () => {
    const beforeMidnight = await order(fixture.a, '2026-11-08T17:59:59Z');
    const atMidnight = await order(fixture.a, '2026-11-08T18:00:00Z');
    const foreign = await order(fixture.b, '2026-11-08T18:00:00Z');
    const handler = app.get(SummarizeOrderCreated);
    for (const [storeId, orderId] of [
      [fixture.a, beforeMidnight],
      [fixture.a, atMidnight],
      [fixture.b, foreign],
      [fixture.b, atMidnight],
    ] as const) {
      await handler.handle({ ...event(storeId, orderId), type: 'order.created' });
    }
    await finishOrderDay(fixture.a, '2026-11-08');
    await finishOrderDay(fixture.a, '2026-11-09');
    await finishOrderDay(fixture.b, '2026-11-08');
    expect(await ordersFor(fixture.a)).toMatchObject([
      { day: '2026-11-08', value: '1' },
      { day: '2026-11-09', value: '1' },
    ]);
    expect(await ordersFor(fixture.b)).toMatchObject([{ day: '2026-11-08', value: '1' }]);
  });

  it('counts the first midnight when the store’s local clock repeats midnight', async () => {
    const storeId = fixture.b;
    const day = '2026-10-25';
    await fixture.connection.pool.query(
      "update stores set time_zone='Atlantic/Azores' where id=$1",
      [storeId],
    );
    try {
      const orderId = await order(storeId, `${day}T00:30:00Z`);
      await app
        .get(SummarizeOrderCreated)
        .handle({ ...event(storeId, orderId), type: 'order.created' });
      await finishOrderDay(storeId, day);
      expect(await ordersFor(storeId)).toContainEqual(expect.objectContaining({ day, value: '1' }));
    } finally {
      await fixture.connection.pool.query("update stores set time_zone='UTC' where id=$1", [
        storeId,
      ]);
    }
  });

  it('queues one refresh for two order events on the same store day', async () => {
    const first = await order(fixture.a, '2026-10-26T05:00:00Z');
    const second = await order(fixture.a, '2026-10-26T06:00:00Z');
    const handler = app.get(SummarizeOrderCreated);
    for (const orderId of [first, second]) {
      await handler.handle({ ...event(fixture.a, orderId), type: 'order.created' });
    }
    const jobs = await queue.getDelayed();
    expect(jobs.map(({ data, opts }) => ({ ...data, delay: opts.delay }))).toEqual([
      { storeId: fixture.a, day: '2026-10-26', delay: 60000 },
    ]);
    await finishOrderDay(fixture.a, '2026-10-26');
    expect(await ordersFor(fixture.a)).toContainEqual(
      expect.objectContaining({ day: '2026-10-26', value: '2' }),
    );
  });

  it('runs another refresh when an order commits while its day is being written', async () => {
    const day = '2026-10-27';
    const clock = vi.mocked(app.get(Clock).now);
    clock.mockReturnValue(new Date('2026-11-19T06:00:59.990Z'));
    const env = loadEnv();
    const release = Promise.withResolvers<void>();
    const summary = app.get(BuildOrderSummaryJob);
    const worker = new Worker(
      QUEUES.sync,
      async (job) => {
        await summary.handle(job.data);
        await release.promise;
      },
      {
        connection: toRedisConnection(env.REDIS_URL),
        prefix: `${env.QUEUE_PREFIX}:order-summaries`,
      },
    );
    const handler = app.get(SummarizeOrderCreated);
    try {
      const first = await order(fixture.a, `${day}T05:00:00Z`);
      await handler.handle({ ...event(fixture.a, first), type: 'order.created' });
      await expect
        .poll(() => ordersFor(fixture.a))
        .toContainEqual(expect.objectContaining({ day, value: '1' }));
      const second = await order(fixture.a, `${day}T06:00:00Z`);
      await handler.handle({ ...event(fixture.a, second), type: 'order.created' });
      release.resolve();
      await expect
        .poll(() => ordersFor(fixture.a))
        .toContainEqual(expect.objectContaining({ day, value: '2' }));
    } finally {
      release.resolve();
      await worker.close();
      clock.mockReturnValue(now);
    }
  });

  it('does not restore a day that aged out while its refresh was queued', async () => {
    const clock = vi.mocked(app.get(Clock).now);
    clock.mockReturnValue(new Date('2026-11-19T17:59:59Z'));
    try {
      const orderId = await order(fixture.a, '2024-11-19T05:00:00Z');
      await app.get(SummarizeOrderCreated).handle({
        ...event(fixture.a, orderId),
        type: 'order.created',
      });
      clock.mockReturnValue(new Date('2026-11-19T18:00:00Z'));
      await finishOrderDay(fixture.a, '2024-11-19');
      expect(await ordersFor(fixture.a)).not.toContainEqual(
        expect.objectContaining({ day: '2024-11-19' }),
      );
    } finally {
      clock.mockReturnValue(now);
    }
  });

  it('retries the source event when the day could not be queued', async () => {
    const orderId = await order(fixture.a, '2026-11-04T05:00:00Z');
    const data = { ...event(fixture.a, orderId), type: 'order.created' };
    const handler = app.get(SummarizeOrderCreated);
    const enqueue = vi.spyOn(queue, 'add').mockRejectedValueOnce(new Error('Queue unavailable'));
    try {
      await expect(handler.handle(data)).rejects.toThrow('Queue unavailable');
      await handler.handle(data);
      await finishOrderDay(fixture.a, '2026-11-04');
      expect(await ordersFor(fixture.a)).toContainEqual(
        expect.objectContaining({ day: '2026-11-04', value: '1' }),
      );
    } finally {
      enqueue.mockRestore();
    }
  });

  it('restates the original day after cancellation and leaves replay unchanged', async () => {
    const orderId = await order(fixture.a, '2026-11-01T05:00:00Z');
    await app.get(SummarizeOrderCreated).handle({
      ...event(fixture.a, orderId),
      type: 'order.created',
    });
    await finishOrderDay(fixture.a, '2026-11-01');
    await fixture.connection.pool.query(
      "update orders set stage='cancelled', cancel_reason='customer_cancelled' where id=$1",
      [orderId],
    );
    const handler = app.get(SummarizeOrderStageChanged);
    const change = {
      ...event(fixture.a, orderId),
      type: 'order.stage_changed',
      payload: { orderId, from: 'to_confirm', to: 'cancelled' },
    };
    await handler.handle(change);
    await finishOrderDay(fixture.a, '2026-11-01');
    const restated = await ordersFor(fixture.a);
    expect(restated).toContainEqual(expect.objectContaining({ day: '2026-11-01', value: '0' }));
    expect(restated.some(({ day }) => day === '2026-11-19')).toBe(false);
    await handler.handle(change);
    await finishOrderDay(fixture.a, '2026-11-01');
    expect(await ordersFor(fixture.a)).toEqual(restated);
  });

  it('restates net spend and delivered orders on the original day after a late return', async () => {
    const orderId = await order(fixture.a, '2026-10-20T18:30:00Z');
    const handler = app.get(SummarizeOrderStageChanged);
    await fixture.connection.pool.query(
      "update orders set stage='delivered', order_discount_poisha=500 where id=$1",
      [orderId],
    );
    await handler.handle({
      ...event(fixture.a, orderId),
      type: 'order.stage_changed',
      payload: { orderId, from: 'with_courier', to: 'delivered' },
    });
    await finishOrderDay(fixture.a, '2026-10-21');
    const metrics = async () =>
      (
        await fixture.connection.pool.query(
          `select day::text, metric, value from store_daily_metrics
           where store_id=$1 and day in ('2026-10-21','2026-11-19')
             and metric in ('orders','net_spend','delivered_orders') and dimension='' order by metric`,
          [fixture.a],
        )
      ).rows;
    expect(await metrics()).toContainEqual({ day: '2026-10-21', metric: 'net_spend', value: '0' });
    await fixture.connection.pool.query(
      "update orders set payment_status='cod_collected', cod_collected_poisha=cod_amount_poisha where id=$1",
      [orderId],
    );
    await app.get(SummarizeOrderCodCollected).handle({
      ...event(fixture.a, orderId),
      type: 'order.cod_collected',
    });
    await finishOrderDay(fixture.a, '2026-10-21');
    expect(await metrics()).toEqual([
      { day: '2026-10-21', metric: 'delivered_orders', value: '1' },
      { day: '2026-10-21', metric: 'net_spend', value: '124500' },
      { day: '2026-10-21', metric: 'orders', value: '1' },
    ]);
    await fixture.connection.pool.query("update orders set stage='returned' where id=$1", [
      orderId,
    ]);
    const returned = {
      ...event(fixture.a, orderId),
      type: 'order.stage_changed',
      payload: { orderId, from: 'delivered', to: 'returned' },
    };
    await handler.handle(returned);
    await finishOrderDay(fixture.a, '2026-10-21');
    const restated = await metrics();
    expect(restated).toEqual([
      { day: '2026-10-21', metric: 'delivered_orders', value: '0' },
      { day: '2026-10-21', metric: 'net_spend', value: '0' },
      { day: '2026-10-21', metric: 'orders', value: '1' },
    ]);
    await handler.handle(returned);
    await finishOrderDay(fixture.a, '2026-10-21');
    expect(await metrics()).toEqual(restated);
  });

  it('replays a source event without rewriting unchanged results', async () => {
    const day = '2026-11-02';
    const orderId = await order(fixture.a, `${day}T12:00:00Z`);
    const created = { ...event(fixture.a, orderId), type: 'order.created' };
    const handler = app.get(SummarizeOrderCreated);
    await handler.handle(created);
    await finishOrderDay(fixture.a, day);
    const before = await ordersFor(fixture.a);
    const clock = vi.mocked(app.get(Clock).now);
    clock.mockReturnValue(new Date('2026-11-19T06:01:00Z'));
    try {
      await handler.handle(created);
      await finishOrderDay(fixture.a, day);
      expect(await ordersFor(fixture.a)).toEqual(before);
    } finally {
      clock.mockReturnValue(now);
    }
  });

  it('records discounted item sales by source and restates a cancellation', async () => {
    const day = '2026-11-05';
    const manual = await order(fixture.a, `${day}T05:00:00Z`);
    const returned = await order(fixture.a, `${day}T06:00:00Z`);
    await fixture.connection.pool.query(
      'update orders set order_discount_poisha=500, delivery_charge_poisha=4500 where id=$1',
      [manual],
    );
    await fixture.connection.pool.query(
      "update orders set source='order_link', stage='returned' where id=$1",
      [returned],
    );
    const created = app.get(SummarizeOrderCreated);
    for (const id of [manual, returned]) {
      await created.handle({ ...event(fixture.a, id), type: 'order.created' });
    }
    await finishOrderDay(fixture.a, day);
    const sales = async () =>
      (
        await fixture.connection.pool.query(
          "select dimension, value from store_daily_metrics where store_id=$1 and day=$2 and metric='sales' and value<>0 order by dimension",
          [fixture.a, day],
        )
      ).rows;
    expect(await sales()).toEqual([
      { dimension: 'manual', value: '124500' },
      { dimension: 'order_link', value: '125000' },
    ]);
    await fixture.connection.pool.query(
      "update orders set stage='cancelled', cancel_reason='customer_cancelled' where id=$1",
      [manual],
    );
    await app.get(SummarizeOrderStageChanged).handle({
      ...event(fixture.a, manual),
      type: 'order.stage_changed',
      payload: { orderId: manual, from: 'to_confirm', to: 'cancelled' },
    });
    await finishOrderDay(fixture.a, day);
    expect(await sales()).toEqual([{ dimension: 'order_link', value: '125000' }]);
  });

  it('moves the first order day on every buyer activity row after a cancellation', async () => {
    const contactId = randomUUID();
    await fixture.connection.pool.query(
      "insert into contacts(id,store_id,name,source,kind) values($1,$2,'রিনা','manual','customer')",
      [contactId, fixture.a],
    );
    const first = await order(fixture.a, '2026-11-03T12:00:00Z', contactId);
    await order(fixture.a, '2026-11-10T12:00:00Z', contactId);
    const activities = async () =>
      (
        await fixture.connection.pool.query(
          `select day::text, (date '1970-01-01' + value::int)::text as first_day
       from store_daily_metrics where store_id=$1 and metric='buyer_activity' and dimension=$2
       order by day`,
          [fixture.a, contactId],
        )
      ).rows;
    await app.get(SummarizeOrderCreated).handle({
      ...event(fixture.a, first),
      type: 'order.created',
    });
    expect(await activities()).toEqual([
      { day: '2026-11-03', first_day: '2026-11-03' },
      { day: '2026-11-10', first_day: '2026-11-03' },
    ]);
    await fixture.connection.pool.query(
      "update orders set stage='cancelled', cancel_reason='customer_cancelled' where id=$1",
      [first],
    );
    await app.get(SummarizeOrderStageChanged).handle({
      ...event(fixture.a, first),
      type: 'order.stage_changed',
      payload: { orderId: first, from: 'to_confirm', to: 'cancelled' },
    });
    expect(await activities()).toEqual([{ day: '2026-11-10', first_day: '2026-11-10' }]);
  });
  it('rebuilds a date range from orders, including an old missing cancellation', async () => {
    await order(fixture.a, '2026-11-13T06:00:00Z');
    const cancelled = await order(fixture.a, '2026-11-14T06:00:00Z');
    const worker = app.get(SummarizeOrderCreated);
    await worker.handle({ ...event(fixture.a, cancelled), type: 'order.created' });
    await finishOrderDay(fixture.a, '2026-11-14');
    await fixture.connection.pool.query(
      "update orders set stage='cancelled', cancel_reason='other' where id=$1",
      [cancelled],
    );
    const summaries = app.get(AnalyticsSummariesService);
    await summaries.refreshOrderDays(fixture.a, { from: '2026-11-13', through: '2026-11-14' });
    const rows = (await ordersFor(fixture.a)).filter(({ day }) =>
      ['2026-11-13', '2026-11-14'].includes(day),
    );
    expect(rows).toMatchObject([
      { day: '2026-11-13', value: '1' },
      { day: '2026-11-14', value: '0' },
    ]);
  });

  it('repairs a missing buyer day and removes activity for an excluded buyer', async () => {
    const contactId = randomUUID();
    await fixture.connection.pool.query(
      "insert into contacts(id,store_id,name,source,kind) values($1,$2,'সুমন','manual','customer')",
      [contactId, fixture.a],
    );
    await order(fixture.a, '2026-11-15T12:00:00Z', contactId);
    const repairs = app.get(AnalyticsSummariesService);
    const activity = async () =>
      (
        await fixture.connection.pool.query(
          "select day::text from store_daily_metrics where store_id=$1 and metric='buyer_activity' and dimension=$2",
          [fixture.a, contactId],
        )
      ).rows;
    await repairs.reconcileBuyerPage(fixture.a, null);
    expect(await activity()).toEqual([{ day: '2026-11-15' }]);
    await fixture.connection.pool.query('update contacts set is_blocked=true where id=$1', [
      contactId,
    ]);
    await repairs.reconcileBuyerPage(fixture.a, null);
    expect(await activity()).toEqual([]);
  });

  it('restates original-day attribution for partial and full returns and reassignment', async () => {
    const day = '2026-11-18';
    const id = await order(fixture.a, day + 'T06:00:00Z');
    const campaign = randomUUID();
    const workflow = randomUUID();
    const db = fixture.connection.pool;
    await db.query(
      "update orders set attributed_source_type='campaign',attributed_source_id=$2,attributed_amount_poisha=120000,attributed_channel='sms' where id=$1",
      [id, campaign],
    );
    const reports = app.get(AnalyticsService);
    const summaries = app.get(AnalyticsSummariesService);
    const period = { from: day, through: day };
    await app.get(SummarizeAttributionCreated).handle({
      ...event(fixture.a, id),
      type: 'attribution.created',
      payload: { orderId: id, sourceType: 'campaign', sourceId: campaign },
    });
    await finishOrderDay(fixture.a, day);
    expect(await reports.marketingRevenue(fixture.a, period)).toMatchObject({ total: 120000n });
    expect(await reports.marketingRevenueByChannel(fixture.a, period)).toEqual([
      { day, channel: 'sms', value: 120000n },
    ]);
    expect(await reports.marketingOrdersByChannel(fixture.a, period)).toEqual([
      { channel: 'sms', value: 1n },
    ]);
    await db.query(
      `update orders set stage='partially_delivered',delivered_items_subtotal_poisha=60000,
       delivered_order_discount_poisha=0 where id=$1`,
      [id],
    );
    await summaries.refreshOrderDays(fixture.a, period);
    expect(await reports.marketingRevenue(fixture.a, period)).toMatchObject({ total: 60000n });
    expect(await reports.marketingRevenueByChannel(fixture.a, period)).toMatchObject([
      { channel: 'sms', value: 60000n },
    ]);
    await db.query(
      "update orders set stage='returned',attributed_source_type='automation',attributed_source_id=$2 where id=$1",
      [id, workflow],
    );
    await summaries.refreshOrderDays(fixture.a, period);
    await summaries.refreshOrderDays(fixture.a, period);
    expect(await reports.marketingRevenue(fixture.a, period)).toMatchObject({ total: 0n });
    const totals = await reports.attributionBySource(fixture.a, period, 'campaign', [campaign]);
    expect(totals[campaign]).toEqual({ orders: '0', revenuePoisha: '0' });
    const workflows = await reports.attributionBySource(fixture.a, period, 'automation', [
      workflow,
    ]);
    expect(workflows[workflow]).toEqual({ orders: '1', revenuePoisha: '0' });

    await db.query(
      `update orders set stage='cancelled',cancel_reason='test',
       attributed_source_type=null,attributed_source_id=null,attributed_amount_poisha=null where id=$1`,
      [id],
    );
    await app.get(SummarizeAttributionRemoved).handle({
      ...event(fixture.a, id),
      type: 'attribution.removed',
    });
    await finishOrderDay(fixture.a, day);
    const cancelled = await reports.attributionBySource(fixture.a, period, 'automation', [
      workflow,
    ]);
    expect(cancelled[workflow]).toEqual({ orders: '0', revenuePoisha: '0' });
  });
});
