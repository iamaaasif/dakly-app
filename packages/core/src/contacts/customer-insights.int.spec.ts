import 'reflect-metadata';
import { randomUUID } from 'node:crypto';

import { Module, type INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { OwnerIsolationFixture } from '../../test/owner-isolation-fixture';
import { AiService } from '../ai/ai.service';
import { Clock } from '../platform/clock';
import { DatabaseModule } from '../platform/database/database.module';
import { CustomerInsightsModule } from './customer-insights.module';
import { CustomerInsightsRepository } from './customer-insights.repository';
import { CustomerInsightsService } from './customer-insights.service';

class TestModule {}
Module({ imports: [DatabaseModule, CustomerInsightsModule] })(TestModule);

// 2026-11-29 in Dhaka. The period is the 90 days from 1 September.
const NOW = new Date('2026-11-29T06:00:00Z');

describe('Customer insights', () => {
  const fixture = new OwnerIsolationFixture();
  const userId = fixture.userA;
  let app: INestApplicationContext;
  let insights: CustomerInsightsService;
  let nextNumber = 1000;

  async function buyer(storeId: string, name: string) {
    const id = randomUUID();
    await fixture.connection.pool.query(
      "insert into contacts (id,store_id,name,source,kind) values ($1,$2,$3,'manual','customer')",
      [id, storeId, name],
    );
    return id;
  }

  async function order(
    storeId: string,
    buyerId: string,
    createdAt: string,
    district: string,
    { stage = 'delivered', source = 'manual' } = {},
  ) {
    const id = randomUUID();
    await fixture.connection.pool.query(
      `insert into orders(id,store_id,number,buyer_contact_id,source,created_by_type,stage,
         recipient_name,recipient_phone,recipient_address,recipient_district,items_subtotal_poisha,
         order_discount_poisha,delivery_charge_poisha,cod_amount_poisha,payment_status,created_at,cancel_reason)
       values ($1,$2,$3,$4,$7,'user',$5,'রিনা','01710000005','Mirpur',$6,50000,0,0,50000,'cod_pending',$8,
         case when $5 = 'cancelled' then 'other' end)`,
      [id, storeId, ++nextNumber, buyerId, stage, district, source, createdAt],
    );
    return id;
  }

  async function scarfLine(storeId: string, orderId: string, variantId: string) {
    await fixture.connection.pool.query(
      `insert into order_items(id,store_id,order_id,variant_id,product_name,variant_title,quantity,
         unit_price_poisha,is_stock_tracked)
       values ($1,$2,$3,$4,'Scarf','Red',1,50000,false)`,
      [randomUUID(), storeId, orderId, variantId],
    );
  }

  const modelRunId = randomUUID();

  beforeAll(async () => {
    await fixture.setup();
    app = await NestFactory.createApplicationContext(TestModule, {
      logger: false,
      abortOnError: false,
    });
    vi.spyOn(app.get(Clock), 'now').mockReturnValue(NOW);
    insights = app.get(CustomerInsightsService);
    // Reply with sentences that use only the figures; the build keeps them.
    vi.spyOn(app.get(AiService), 'run').mockImplementation(
      async (_store, request) =>
        ({
          kind: 'output',
          output: request.output.parse({ fact: 'ফ্যাক্ট', tip: 'পরামর্শ' }),
          aiRunId: modelRunId,
        }) as never,
    );

    const categoryId = randomUUID();
    const productId = randomUUID();
    const variantId = randomUUID();
    const pool = fixture.connection.pool;
    await pool.query("insert into product_categories(id,store_id,name) values ($1,$2,'Scarves')", [
      categoryId,
      fixture.a,
    ]);
    await pool.query(
      "insert into products(id,store_id,name,category_id) values ($1,$2,'Scarf',$3)",
      [productId, fixture.a, categoryId],
    );
    await pool.query(
      "insert into product_variants(id,store_id,product_id,title) values ($1,$2,$3,'Red')",
      [variantId, fixture.a, productId],
    );

    // Six customers first bought a scarf in April; four came back inside 90 days.
    for (let index = 0; index < 6; index++) {
      const id = await buyer(fixture.a, `Cohort ${index}`);
      await scarfLine(
        fixture.a,
        await order(fixture.a, id, '2026-04-10T09:00:00Z', 'Dhaka'),
        variantId,
      );
      if (index < 4) await order(fixture.a, id, '2026-05-10T09:00:00Z', 'Dhaka');
    }
    // Fifty customers with two orders each in the period: 30 in Dhaka, 20 in Chattogram.
    for (let index = 0; index < 50; index++) {
      const id = await buyer(fixture.a, `Regular ${index}`);
      const district = index < 30 ? 'Dhaka' : 'Chattogram';
      await order(
        fixture.a,
        id,
        index < 20 ? '2026-11-19T13:00:00Z' : '2026-10-05T03:00:00Z',
        district,
      );
      const recent = await order(fixture.a, id, '2026-11-27T14:00:00Z', district);
      if (index === 0)
        await pool.query(
          "update orders set payment_status='paid',cod_amount_poisha=0 where id=$1",
          [recent],
        );
    }
    // Three customers who order every 30 days, so their next order is due tomorrow.
    for (let index = 0; index < 3; index++) {
      const id = await buyer(fixture.a, `Monthly ${index}`);
      await order(fixture.a, id, '2026-10-01T03:00:00Z', 'Sylhet');
      await order(fixture.a, id, '2026-10-31T03:00:00Z', 'Sylhet');
    }
    // A cancelled order never counts.
    await order(fixture.a, await buyer(fixture.a, 'Cancelled'), '2026-11-20T03:00:00Z', 'Dhaka', {
      stage: 'cancelled',
    });
    const other = await buyer(fixture.b, 'Karim');
    await order(fixture.b, other, '2026-11-20T03:00:00Z', 'Dhaka');
  });

  afterAll(async () => {
    await app?.close();
    for (const table of [
      'customer_insights',
      'order_items',
      'orders',
      'contacts',
      'product_variants',
      'products',
    ]) {
      await fixture.connection.pool.query(`delete from ${table} where store_id=any($1::uuid[])`, [
        [fixture.a, fixture.b],
      ]);
    }
    await fixture.connection.pool.query('delete from product_categories where store_id=$1', [
      fixture.a,
    ]);
    await fixture.close();
  });

  it('shows no cards before the first nightly build, and counts only live orders', async () => {
    const before = await insights.list(fixture.a, 'all');
    expect(before).toMatchObject({
      periodStart: '2026-09-01',
      periodEnd: '2026-11-29',
      ordersInPeriod: 106,
      kpis: { repeatPurchasePercent: 100, usualGapDays: 53, averageSpendPoisha: 943 },
      ready: true,
      insights: [],
    });
  });

  it('uses the following week when the current slot is too close', async () => {
    const repository = app.get(CustomerInsightsRepository);
    await expect(
      repository.nextCampaignTime(fixture.a, {
        weekday: 5,
        hour: 20,
        timeZone: 'Asia/Dhaka',
        earliest: new Date('2026-12-04T14:30:00Z'),
      }),
    ).resolves.toBe('2026-12-11T14:00:00.000Z');
  });

  it('builds the five cards from the orders', async () => {
    await insights.rebuild(fixture.a);
    const { insights: cards, suggestedCampaignTime } = await insights.list(fixture.a, 'all');
    expect(suggestedCampaignTime).toBe('2026-12-04T14:00:00.000Z');
    expect(cards.map((card) => card.kind)).toEqual([
      'first_product_regulars',
      'due_to_reorder',
      'best_time',
      'loyalty_steps',
      'places',
    ]);
    const figures = Object.fromEntries(cards.map((card) => [card.kind, card.figures]));
    expect(cards.every((card) => card.factText === 'ফ্যাক্ট' && card.tipText === 'পরামর্শ')).toBe(
      true,
    );
    const untraced = await fixture.connection.pool.query(
      'select count(*)::int as total from customer_insights where store_id = $1 and fact_text is not null and ai_run_id is distinct from $2',
      [fixture.a, modelRunId],
    );
    expect(untraced.rows).toEqual([{ total: 0 }]);
    expect(figures.first_product_regulars).toMatchObject({
      categories: [
        { categoryName: 'Scarves', customers: 6, boughtAgain: 4, percentBoughtAgain: 66.7 },
      ],
    });
    // The three monthly buyers are due tomorrow. The 20 early regulars (8 days apart) are due on
    // 5 December, outside the five-day margin but inside the first week; the other 30 wait 53 days.
    expect(figures.due_to_reorder).toMatchObject({
      dueNow: 3,
      weeks: [{ customers: 23 }, { customers: 0 }, { customers: 0 }, { customers: 0 }],
    });
    // Friday 20:00 in Dhaka is 50 orders, Thursday 19:00 is the 20 early ones.
    expect(figures.best_time).toEqual({
      kind: 'best_time',
      topSlots: [
        { weekday: 5, hour: 20, orders: 50 },
        { weekday: 4, hour: 19, orders: 20 },
      ],
    });
    expect(figures.loyalty_steps).toEqual({
      kind: 'loyalty_steps',
      buyers: 53,
      reachedSecond: 53,
      reachedThird: 0,
      reachedFifth: 0,
    });
    expect(figures.places).toMatchObject({
      districts: [
        { district: 'Dhaka', orders: 60, customers: 30, percentRepeat: 100 },
        { district: 'Chattogram', orders: 40, customers: 20, percentRepeat: 100 },
        { district: 'Sylhet', orders: 6, customers: 3, percentRepeat: 100 },
      ],
    });
  });

  it('keeps a hidden card hidden through the next build', async () => {
    const { insights: cards } = await insights.list(fixture.a, 'all');
    await insights.hide(fixture.a, userId, cards[0]!.id);
    await insights.rebuild(fixture.a);
    const after = await insights.list(fixture.a, 'all');
    expect(after.insights.map((card) => card.kind)).not.toContain('first_product_regulars');
    expect(after.insights).toHaveLength(4);
  });

  it('keeps one shop out of another and filters by where the order came from', async () => {
    await expect(insights.hide(fixture.b, userId, randomUUID())).rejects.toMatchObject({
      code: 'CUSTOMER_INSIGHT_NOT_FOUND',
    });
    const other = await insights.list(fixture.b, 'all');
    expect(other).toMatchObject({ ordersInPeriod: 1, ready: false, insights: [] });
    const facebook = await insights.list(fixture.a, 'facebook');
    expect(facebook).toMatchObject({ ordersInPeriod: 0, ready: false });
    const store = await insights.list(fixture.a, 'store');
    expect(store.ordersInPeriod).toBe(106);
  });
});
