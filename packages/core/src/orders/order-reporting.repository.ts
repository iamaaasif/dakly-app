import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, gt, inArray, isNotNull, lt, ne, sql } from 'drizzle-orm';

import { orderItems, orders } from '@dakly/db/schema/orders';
import { productVariants } from '@dakly/db/schema/products';

import { TenantDatabase } from '../platform/database/tenant-database';

const DELIVERED = sql`stage in ('delivered', 'partially_delivered')`;
export const NET_SPEND = sql<string>`coalesce(sum(coalesce(delivered_items_subtotal_poisha, items_subtotal_poisha)
  - coalesce(delivered_order_discount_poisha, order_discount_poisha)) filter (
  where ${DELIVERED} and (
    payment_status = 'paid'
    or (payment_status = 'advance_paid' and cod_amount_poisha = 0)
    or (payment_status = 'cod_collected' and cod_collected_poisha >= cod_amount_poisha)
  )), 0)::text`;

@Injectable()
export class OrderReportingRepository {
  constructor(@Inject(TenantDatabase) private readonly database: TenantDatabase) {}

  async reportingAnchor(storeId: string, orderId: string, timeZone: string) {
    const [order] = await this.database.forStore(storeId, (tx) =>
      tx
        .select({
          day: sql<string>`(${orders.createdAt} at time zone ${timeZone})::date::text`,
          buyerContactId: orders.buyerContactId,
        })
        .from(orders)
        .where(and(eq(orders.storeId, storeId), eq(orders.id, orderId))),
    );
    return order;
  }

  async reportBuyerIds(
    storeId: string,
    after: string | null,
    { timeZone, since, limit }: { timeZone: string; since: string; limit: number },
  ) {
    const rows = await this.database.forStore(storeId, (tx) =>
      tx
        .selectDistinct({ id: sql<string>`${orders.buyerContactId}` })
        .from(orders)
        .where(
          and(
            eq(orders.storeId, storeId),
            isNotNull(orders.buyerContactId),
            after ? gt(orders.buyerContactId, after) : undefined,
            ne(orders.stage, 'cancelled'),
            retainedOrders(since, timeZone),
          ),
        )
        .orderBy(asc(orders.buyerContactId))
        .limit(limit),
    );
    return rows.map(({ id }) => id);
  }

  async oldestRetainedOrderDay(storeId: string, timeZone: string, since: string) {
    const [order] = await this.database.forStore(storeId, (tx) =>
      tx
        .select({ day: sql<string>`(${orders.createdAt} at time zone ${timeZone})::date::text` })
        .from(orders)
        .where(and(eq(orders.storeId, storeId), retainedOrders(since, timeZone)))
        .orderBy(asc(orders.createdAt))
        .limit(1),
    );
    return order?.day;
  }

  async buyerActivityDays(storeId: string, contactId: string, timeZone: string, since: string) {
    const { rows } = await this.database.forStore(storeId, (tx) =>
      tx.execute<{ day: string; firstDay: number }>(sql`
        with first_order as (
          select (created_at at time zone ${timeZone})::date - date '1970-01-01' as day
          from orders where store_id = ${storeId} and buyer_contact_id = ${contactId}
            and stage <> 'cancelled'
          order by created_at limit 1
        )
        select distinct (o.created_at at time zone ${timeZone})::date::text as day,
          first_order.day as "firstDay"
        from orders o cross join first_order
        where o.store_id = ${storeId} and o.buyer_contact_id = ${contactId}
          and o.stage <> 'cancelled'
          and o.created_at >= (${since}::date - 1)::timestamp at time zone 'UTC'
          and (o.created_at at time zone ${timeZone})::date >= ${since}::date
      `),
    );
    return rows;
  }

  dailyOrderMetrics(storeId: string, range: { from: string; through: string; timeZone: string }) {
    const { from, through, timeZone } = range;
    const day = sql`(${orders.createdAt} at time zone ${timeZone})::date`;
    return this.database.forStore(storeId, (tx) =>
      tx
        .select({
          day: sql<string>`${day}::text`,
          source: orders.source,
          orders: sql<string>`count(*)::text`,
          sales: sql<string>`sum(${orders.itemsSubtotalPoisha} - ${orders.orderDiscountPoisha})::text`,
          delivered_orders: sql<string>`count(*) filter (where ${DELIVERED})::text`,
          net_spend: NET_SPEND,
        })
        .from(orders)
        .where(
          and(
            eq(orders.storeId, storeId),
            ne(orders.stage, 'cancelled'),
            // The UTC bounds keep the index usable when local midnight repeats.
            sql`${orders.createdAt} >= (${from}::date - 1)::timestamp at time zone 'UTC' and ${orders.createdAt} < (${through}::date + 2)::timestamp at time zone 'UTC'`,
            sql`${day} between ${from}::date and ${through}::date`,
          ),
        )
        .groupBy(sql`1`, orders.source),
    );
  }

  // Orders the AI agent created itself, cancelled ones left out; money is after discount, delivery left out.
  async aiOrders(
    storeId: string,
    { from, through, timeZone }: { from: string; through: string; timeZone: string },
  ) {
    const day = sql`(${orders.createdAt} at time zone ${timeZone})::date`;
    const [row] = await this.database.forStore(storeId, (tx) =>
      tx
        .select({
          count: sql<number>`count(*)::int`,
          salesPoisha: sql<string>`coalesce(sum(${orders.itemsSubtotalPoisha} - ${orders.orderDiscountPoisha}), 0)::text`,
        })
        .from(orders)
        .where(
          and(
            eq(orders.storeId, storeId),
            eq(orders.createdByType, 'ai'),
            ne(orders.stage, 'cancelled'),
            sql`${day} >= ${from}::date and ${day} <= ${through}::date`,
          ),
        ),
    );
    return { count: row?.count ?? 0, salesPoisha: BigInt(row?.salesPoisha ?? '0') };
  }

  // Marketing orders whose every item has a cost price. An order with an unknown cost is counted apart
  // and left out of the money, because a missing cost is not zero. Cancelled and returned orders earn nothing.
  async marketingProfitInputs(
    storeId: string,
    { from, through, timeZone }: { from: string; through: string; timeZone: string },
  ) {
    const { rows } = await this.database.forStore(storeId, (tx) =>
      tx.execute<{
        counted: number;
        excluded: number;
        revenue: string;
        product_cost: string;
        delivery_cost: string;
      }>(sql`
        select (count(*) filter (where is_known))::int as counted,
          (count(*) filter (where not is_known))::int as excluded,
          coalesce(sum(attributed_amount_poisha) filter (where is_known), 0)::text as revenue,
          coalesce(sum(item_cost) filter (where is_known), 0)::text as product_cost,
          coalesce(sum(coalesce(courier_charge_poisha, 0) + coalesce(cod_fee_poisha, 0))
            filter (where is_known), 0)::text as delivery_cost
        from (
          select o.attributed_amount_poisha, o.courier_charge_poisha, o.cod_fee_poisha,
            not exists (
              select 1 from order_items i
              where i.store_id = o.store_id and i.order_id = o.id and i.unit_cost_poisha is null
            ) as is_known,
            (select coalesce(sum(coalesce(i.delivered_quantity, i.quantity) * i.unit_cost_poisha), 0)
              from order_items i where i.store_id = o.store_id and i.order_id = o.id) as item_cost
          from orders o
          where o.store_id = ${storeId} and o.attributed_source_type is not null
            and o.stage not in ('cancelled', 'returned')
            and (o.created_at at time zone ${timeZone})::date between ${from}::date and ${through}::date
        ) marketing`),
    );
    // An aggregate always returns one row.
    const row = rows[0] ?? {
      counted: 0,
      excluded: 0,
      revenue: '0',
      product_cost: '0',
      delivery_cost: '0',
    };
    return {
      counted: row.counted,
      excluded: row.excluded,
      revenuePoisha: BigInt(row.revenue),
      productCostPoisha: BigInt(row.product_cost),
      deliveryCostPoisha: BigInt(row.delivery_cost),
    };
  }

  async topProducts(
    storeId: string,
    { from, through, timeZone }: { from: string; through: string; timeZone: string },
    limit: number,
  ) {
    const day = sql`(${orders.createdAt} at time zone ${timeZone})::date`;
    const units = sql<string>`sum(${orderItems.quantity})`;
    const salesPoisha = sql<string>`sum(${orderItems.quantity} * ${orderItems.unitPricePoisha} - ${orderItems.lineDiscountPoisha})`;
    const rows = await this.database.forStore(storeId, (tx) =>
      tx
        .select({
          // A renamed product shows its latest name.
          name: sql<string>`(array_agg(${orderItems.productName} order by ${orders.createdAt} desc))[1]`,
          units: sql<string>`${units}::text`,
          salesPoisha: sql<string>`${salesPoisha}::text`,
        })
        .from(orderItems)
        .innerJoin(
          orders,
          and(eq(orders.storeId, orderItems.storeId), eq(orders.id, orderItems.orderId)),
        )
        .innerJoin(
          productVariants,
          and(
            eq(productVariants.storeId, orderItems.storeId),
            eq(productVariants.id, orderItems.variantId),
          ),
        )
        .where(
          and(
            eq(orders.storeId, storeId),
            ne(orders.stage, 'cancelled'),
            sql`${orders.createdAt} >= (${from}::date - 1)::timestamp at time zone 'UTC' and ${orders.createdAt} < (${through}::date + 2)::timestamp at time zone 'UTC'`,
            sql`${day} between ${from}::date and ${through}::date`,
          ),
        )
        .groupBy(productVariants.productId)
        .orderBy(sql`${units} desc`, sql`${salesPoisha} desc`, productVariants.productId)
        .limit(limit),
    );
    return rows.map(({ name, units: sold, salesPoisha: sales }) => ({
      name,
      units: Number(sold),
      salesPoisha: BigInt(sales),
    }));
  }

  reportingDays(storeId: string, orderIds: string[], timeZone: string) {
    return this.database.forStore(storeId, (tx) =>
      tx
        .selectDistinct({
          day: sql<string>`(${orders.createdAt} at time zone ${timeZone})::date::text`,
        })
        .from(orders)
        .where(and(eq(orders.storeId, storeId), inArray(orders.id, orderIds))),
    );
  }

  dailyAttributionMetrics(
    storeId: string,
    {
      from,
      through,
      timeZone,
    }: {
      from: string;
      through: string;
      timeZone: string;
    },
  ) {
    const day = sql`(${orders.createdAt} at time zone ${timeZone})::date`;
    // Three groups: the day total, each campaign or workflow, and each channel for the Overview chart.
    const dimension = sql<string>`case
      when grouping(${orders.attributedSourceType}) = 1 and grouping(${orders.attributedChannel}) = 0
        then 'channel:' || coalesce(${orders.attributedChannel}, 'unknown')
      else coalesce(${orders.attributedSourceType} || ':' || ${orders.attributedSourceId}::text, '')
    end`;
    const captured = sql`coalesce(${orders.attributedAmountPoisha}, 0)`;
    const kept = sql`(coalesce(${orders.deliveredItemsSubtotalPoisha}, ${orders.itemsSubtotalPoisha})
      - coalesce(${orders.deliveredOrderDiscountPoisha}, ${orders.orderDiscountPoisha}))`;
    const net = sql`case
      when ${orders.stage} = 'returned' then 0
      when ${orders.stage} = 'partially_delivered' then ${kept}
      else ${captured} end`;
    return this.database.forStore(storeId, (tx) =>
      tx
        .select({
          day: sql<string>`${day}::text`,
          dimension,
          marketing_orders: sql<string>`count(*)::text`,
          marketing_revenue: sql<string>`sum(${net})::text`,
        })
        .from(orders)
        .where(
          and(
            eq(orders.storeId, storeId),
            ne(orders.stage, 'cancelled'),
            isNotNull(orders.attributedSourceType),
            isNotNull(orders.attributedSourceId),
            sql`${orders.createdAt} >= (${from}::date - 1)::timestamp at time zone 'UTC' and ${orders.createdAt} < (${through}::date + 2)::timestamp at time zone 'UTC'`,
            sql`${day} between ${from}::date and ${through}::date`,
          ),
        )
        .groupBy(
          sql`grouping sets ((1), (1, ${orders.attributedSourceType}, ${orders.attributedSourceId}), (1, ${orders.attributedChannel}))`,
        ),
    );
  }

  async buyerContactId(storeId: string, orderId: string) {
    const [order] = await this.database.forStore(storeId, (tx) =>
      tx
        .select({ contactId: orders.buyerContactId })
        .from(orders)
        .where(and(eq(orders.storeId, storeId), eq(orders.id, orderId))),
    );
    return order?.contactId;
  }

  // What a workflow trigger filter looks at. Undefined when the buyer was purged or never linked.
  async triggerFacts(storeId: string, orderId: string) {
    return this.database.forStore(storeId, async (tx) => {
      const [order] = await tx
        .select({
          contactId: orders.buyerContactId,
          number: orders.number,
          paymentStatus: orders.paymentStatus,
          bdAreaId: orders.recipientBdAreaId,
          itemsSubtotalPoisha: orders.itemsSubtotalPoisha,
          orderDiscountPoisha: orders.orderDiscountPoisha,
          deliveryChargePoisha: orders.deliveryChargePoisha,
          deliveredItemsSubtotalPoisha: orders.deliveredItemsSubtotalPoisha,
          deliveredOrderDiscountPoisha: orders.deliveredOrderDiscountPoisha,
        })
        .from(orders)
        .where(and(eq(orders.storeId, storeId), eq(orders.id, orderId)));
      if (!order?.contactId) return undefined;
      const products = await tx
        .selectDistinct({ productId: productVariants.productId })
        .from(orderItems)
        .innerJoin(productVariants, eq(productVariants.id, orderItems.variantId))
        .where(and(eq(orderItems.storeId, storeId), eq(orderItems.orderId, orderId)));
      const [earlier] = await tx
        .select({ id: orders.id })
        .from(orders)
        .where(
          and(
            eq(orders.storeId, storeId),
            eq(orders.buyerContactId, order.contactId),
            ne(orders.stage, 'cancelled'),
            lt(orders.number, order.number),
          ),
        )
        .limit(1);
      return {
        ...order,
        contactId: order.contactId,
        productIds: products.map(({ productId }) => productId),
        isFirstOrder: !earlier,
      };
    });
  }

  // Where the order stands now, for a workflow that leaves once it is confirmed or cancelled.
  async progress(storeId: string, orderId: string) {
    const [order] = await this.database.forStore(storeId, (tx) =>
      tx
        .select({ stage: orders.stage, confirmedAt: orders.confirmedAt })
        .from(orders)
        .where(and(eq(orders.storeId, storeId), eq(orders.id, orderId))),
    );
    return (
      order && {
        isCancelled: order.stage === 'cancelled',
        isConfirmed: !!order.confirmedAt,
        isAwaitingConfirmation: order.stage === 'to_confirm',
      }
    );
  }

  // Read live from orders, not from contact_stats, so a workflow that starts on this order sees it
  // before the stats job has run.
  async buyerTotals(storeId: string, contactId: string) {
    const result = await this.database.forStore(storeId, (tx) =>
      tx.execute<{ ordersCount: number; netSpendPoisha: string }>(sql`
        select count(*)::int as "ordersCount", ${NET_SPEND} as "netSpendPoisha"
        from orders
        where store_id = ${storeId} and buyer_contact_id = ${contactId} and stage <> 'cancelled'
      `),
    );
    const totals = result.rows[0]!;
    return { ordersCount: totals.ordersCount, netSpendPoisha: Number(totals.netSpendPoisha) };
  }

  async contactOrderTotals(storeId: string, contactId: string, timeZone: string) {
    const result = await this.database.forStore(storeId, (tx) =>
      tx.execute<{
        ordersCount: number;
        deliveredCount: number;
        returnedCount: number;
        netSpendPoisha: string;
        firstOrderAt: string | null;
        lastOrderAt: string | null;
        usualGapDays: number | null;
      }>(sql`
      with buyer_orders as (
        select stage, created_at, items_subtotal_poisha, order_discount_poisha,
          delivered_items_subtotal_poisha, delivered_order_discount_poisha,
          cod_amount_poisha, cod_collected_poisha, payment_status,
          (created_at at time zone ${timeZone})::date as day,
          lag((created_at at time zone ${timeZone})::date) over (order by created_at) as previous_day
        from orders where store_id = ${storeId} and buyer_contact_id = ${contactId}
          and stage <> 'cancelled'
      )
      select count(*)::int as "ordersCount",
        count(*) filter (where ${DELIVERED})::int as "deliveredCount",
        count(*) filter (where stage = 'returned')::int as "returnedCount",
        ${NET_SPEND} as "netSpendPoisha",
        min(created_at) as "firstOrderAt", max(created_at) as "lastOrderAt",
        percentile_cont(0.5) within group (order by day - previous_day) as "usualGapDays"
      from buyer_orders
    `),
    );
    const totals = result.rows[0]!;
    return {
      ...totals,
      netSpendPoisha: BigInt(totals.netSpendPoisha),
      firstOrderAt: totals.firstOrderAt === null ? null : new Date(totals.firstOrderAt),
      lastOrderAt: totals.lastOrderAt === null ? null : new Date(totals.lastOrderAt),
    };
  }
}

function retainedOrders(since: string, timeZone: string) {
  return sql`${orders.createdAt} >= (${since}::date - 1)::timestamp at time zone 'UTC'
    and (${orders.createdAt} at time zone ${timeZone})::date >= ${since}::date`;
}
