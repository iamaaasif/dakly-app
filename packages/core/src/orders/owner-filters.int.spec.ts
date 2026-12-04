import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { OwnerIsolationFixture } from '../../test/owner-isolation-fixture';
import { BuyerOrdersRepository } from './buyer-orders.repository';
import { OrderAttributionRepository } from './order-attribution.repository';
import { OrderInvoiceRepository } from './order-invoice.repository';
import { OrderReportingRepository } from './order-reporting.repository';
import { OrderShippingLabelsRepository } from './order-shipping-labels.repository';

describe('order summaries without RLS assistance', () => {
  const fixture = new OwnerIsolationFixture();
  const repository = new OrderReportingRepository(fixture.tenant);
  const invoices = new OrderInvoiceRepository(fixture.tenant);
  const shippingLabels = new OrderShippingLabelsRepository(fixture.tenant);
  const timeZone = 'Asia/Dhaka';
  const day = '2026-11-05';

  beforeAll(() => fixture.setup());
  afterAll(async () => {
    await fixture.connection.pool.query('delete from orders where store_id=any($1::uuid[])', [
      [fixture.a, fixture.b],
    ]);
    for (const storeId of [fixture.a, fixture.b]) {
      await fixture.connection.pool.query('delete from product_variants where store_id=$1', [
        storeId,
      ]);
      await fixture.connection.pool.query('delete from products where store_id=$1', [storeId]);
    }
    await fixture.close();
  });

  it('counts only seven-day post credits for non-cancelled orders in the selected store', async () => {
    const measured = randomUUID();
    const attribution = new OrderAttributionRepository(fixture.tenant);
    for (const [number, storeId, sourceType, windowDays, stage] of [
      [9001, fixture.a, 'post', 7, 'to_confirm'],
      [9002, fixture.a, 'post', 7, 'to_confirm'],
      [9003, fixture.a, 'post', 7, 'cancelled'],
      [9004, fixture.a, 'post', 3, 'to_confirm'],
      [9005, fixture.a, 'campaign', 7, 'to_confirm'],
      [9001, fixture.b, 'post', 7, 'to_confirm'],
    ] as const) {
      await fixture.connection.pool.query(
        `insert into orders(id,store_id,number,source,created_by_type,recipient_name,recipient_phone,
          recipient_address,recipient_district,items_subtotal_poisha,cod_amount_poisha,
          attributed_source_type,attributed_source_id,attributed_window_days,stage,cancel_reason)
         values(gen_random_uuid(),$1,$2,'manual','user','রিনা','01710000005','Mirpur','Dhaka',12000,12000,
          $3,$4,$5,$6,case when $6 = 'cancelled' then 'duplicate' end)`,
        [storeId, number, sourceType, measured, windowDays, stage],
      );
    }

    expect(await attribution.countByPost(fixture.a, [measured])).toEqual([
      { postId: measured, total: 2 },
    ]);
    expect(await attribution.countByPost(fixture.a, [randomUUID()])).toEqual([]);
  });

  it('looks up and counts only orders in the selected store', async () => {
    const ownOrder = randomUUID();
    const foreignOrder = randomUUID();
    const foreignBuyer = randomUUID();
    await fixture.connection.pool.query(
      "insert into contacts(id,store_id,name,source,kind) values($1,$2,'রিনা','manual','customer')",
      [foreignBuyer, fixture.b],
    );
    await fixture.connection.pool.query(
      `insert into orders(id,store_id,number,source,created_by_type,recipient_name,
        recipient_phone,recipient_address,recipient_district,items_subtotal_poisha,
        cod_amount_poisha,created_at,buyer_contact_id) values
       ($1,$2,1001,'manual','user','রিনা','01710000005','Mirpur','Dhaka',12000,12000,'2026-11-05T05:00:00Z',null),
       ($3,$4,1001,'manual','user','রিনা','01710000005','Mirpur','Dhaka',50000,50000,'2026-11-05T05:00:00Z',$5)`,
      [ownOrder, fixture.a, foreignOrder, fixture.b, foreignBuyer],
    );
    expect(await repository.reportingAnchor(fixture.a, foreignOrder, timeZone)).toBeUndefined();
    const buyerOrders = new BuyerOrdersRepository(fixture.tenant);
    const period = {
      contactId: foreignBuyer,
      after: new Date('2026-11-05T04:00:00Z'),
      through: new Date('2026-11-05T05:00:00Z'),
      triggerOrderId: null,
    };
    expect(await buyerOrders.hasPlacedOrder(fixture.a, period)).toBe(false);
    expect(await buyerOrders.hasPlacedOrder(fixture.b, period)).toBe(true);
    expect(
      await buyerOrders.hasPlacedOrder(fixture.b, { ...period, triggerOrderId: foreignOrder }),
    ).toBe(false);
    expect(await invoices.find(fixture.a, ownOrder)).toMatchObject([
      { order: { codAmountPoisha: 12000 }, item: null },
    ]);
    expect(await invoices.find(fixture.a, foreignOrder)).toEqual([]);
    expect(await shippingLabels.find(fixture.a, [ownOrder, foreignOrder])).toMatchObject([
      { id: ownOrder, codAmountPoisha: 12000, itemCount: 0 },
    ]);
    expect(await repository.buyerActivityDays(fixture.a, foreignBuyer, timeZone, day)).toEqual([]);
    expect(
      await repository.dailyOrderMetrics(fixture.a, { from: day, through: day, timeZone }),
    ).toMatchObject([{ day, source: 'manual', orders: '1', sales: '12000' }]);

    const productId = randomUUID();
    const variantId = randomUUID();
    await fixture.connection.pool.query(
      "insert into products(id,store_id,name) values($1,$2,'জামদানি')",
      [productId, fixture.b],
    );
    await fixture.connection.pool.query(
      "insert into product_variants(id,store_id,product_id,title) values($1,$2,$3,'নীল')",
      [variantId, fixture.b, productId],
    );
    await fixture.connection.pool.query("update orders set stage='delivered' where id=$1", [
      foreignOrder,
    ]);
    await fixture.connection.pool.query(
      `insert into order_items(id,store_id,order_id,variant_id,product_name,variant_title,
         quantity,unit_price_poisha,is_stock_tracked)
       values(gen_random_uuid(),$1,$2,$3,'জামদানি','নীল',1,50000,false)`,
      [fixture.b, foreignOrder, variantId],
    );
    expect(await buyerOrders.lastDeliveredItem(fixture.b, foreignBuyer)).toEqual({
      name: 'জামদানি',
      variantId,
    });
    expect(await buyerOrders.lastDeliveredItem(fixture.a, foreignBuyer)).toBeUndefined();
    const companion = randomUUID();
    await fixture.connection.pool.query(
      "insert into product_variants(id,store_id,product_id,title) values($1,$2,$3,'সবুজ')",
      [companion, fixture.b, productId],
    );
    await fixture.connection.pool.query(
      `insert into order_items(id,store_id,order_id,variant_id,product_name,variant_title,
         quantity,unit_price_poisha,is_stock_tracked)
       values(gen_random_uuid(),$1,$2,$3,'জামদানি','সবুজ',1,50000,false)`,
      [fixture.b, foreignOrder, companion],
    );
    expect(await buyerOrders.coPurchasedVariants(fixture.b, variantId)).toEqual([companion]);
    expect(await buyerOrders.coPurchasedVariants(fixture.a, variantId)).toEqual([]);
  });
  it('keeps buyer activity at both midnights of a retained local day', async () => {
    const localDay = '2026-10-25';
    const buyerId = randomUUID();
    await fixture.connection.pool.query(
      "insert into contacts(id,store_id,name,source,kind) values($1,$2,'রিনা','manual','customer')",
      [buyerId, fixture.a],
    );
    await fixture.connection.pool.query(
      `insert into orders(id,store_id,number,source,created_by_type,recipient_name,
        recipient_phone,recipient_address,recipient_district,items_subtotal_poisha,
        cod_amount_poisha,created_at,buyer_contact_id) values
       ($1,$2,1002,'manual','user','রিনা','01710000005','Mirpur','Dhaka',12000,12000,'2026-10-25T00:30:00Z',$3)`,
      [randomUUID(), fixture.a, buyerId],
    );
    expect(
      await repository.buyerActivityDays(fixture.a, buyerId, 'Atlantic/Azores', localDay),
    ).toMatchObject([{ day: localDay }]);
    expect(await repository.oldestRetainedOrderDay(fixture.a, 'Atlantic/Azores', localDay)).toBe(
      localDay,
    );
    expect(
      await repository.reportBuyerIds(fixture.a, null, {
        timeZone: 'Atlantic/Azores',
        since: localDay,
        limit: 100,
      }),
    ).toEqual([buyerId]);
  });
});
