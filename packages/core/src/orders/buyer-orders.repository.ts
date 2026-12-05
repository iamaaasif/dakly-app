import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, gt, inArray, isNull, lte, ne, or, sql } from 'drizzle-orm';

import { orderItems, orders } from '@dakly/db/schema/orders';

import { TenantDatabase } from '../platform/database/tenant-database';

const columns = {
  id: orders.id,
  number: orders.number,
  stage: orders.stage,
  paymentStatus: orders.paymentStatus,
  itemsSubtotalPoisha: orders.itemsSubtotalPoisha,
  orderDiscountPoisha: orders.orderDiscountPoisha,
  deliveryChargePoisha: orders.deliveryChargePoisha,
  deliveredItemsSubtotalPoisha: orders.deliveredItemsSubtotalPoisha,
  deliveredOrderDiscountPoisha: orders.deliveredOrderDiscountPoisha,
  courier: orders.courier,
  trackingCode: orders.trackingCode,
  createdAt: orders.createdAt,
};

@Injectable()
export class BuyerOrdersRepository {
  constructor(@Inject(TenantDatabase) private readonly database: TenantDatabase) {}

  list(storeId: string, contactId: string, limit: number) {
    return this.database.forStore(storeId, (tx) =>
      tx
        .select(columns)
        .from(orders)
        .where(and(eq(orders.storeId, storeId), eq(orders.buyerContactId, contactId)))
        .orderBy(desc(orders.number))
        .limit(limit),
    );
  }

  async find(storeId: string, contactId: string, number: number) {
    const [order] = await this.database.forStore(storeId, (tx) =>
      tx
        .select(columns)
        .from(orders)
        .where(
          and(
            eq(orders.storeId, storeId),
            eq(orders.buyerContactId, contactId),
            eq(orders.number, number),
          ),
        ),
    );
    return order;
  }

  async hasPlacedOrder(
    storeId: string,
    {
      contactId,
      after,
      through,
      triggerOrderId,
    }: {
      contactId: string;
      after: Date;
      through: Date;
      triggerOrderId: string | null;
    },
  ): Promise<boolean> {
    const rows = await this.database.forStore(storeId, (tx) =>
      tx
        .select({ id: orders.id })
        .from(orders)
        .where(
          and(
            eq(orders.storeId, storeId),
            eq(orders.buyerContactId, contactId),
            gt(orders.createdAt, after),
            lte(orders.createdAt, through),
            ne(orders.stage, 'cancelled'),
            triggerOrderId ? ne(orders.id, triggerOrderId) : undefined,
          ),
        )
        .limit(1),
    );
    return rows.length > 0;
  }

  async lastDeliveredItem(storeId: string, contactId: string) {
    const [item] = await this.database.forStore(storeId, (tx) =>
      tx
        .select({ name: orderItems.productName, variantId: orderItems.variantId })
        .from(orders)
        .innerJoin(
          orderItems,
          and(eq(orderItems.storeId, orders.storeId), eq(orderItems.orderId, orders.id)),
        )
        .where(
          and(eq(orders.storeId, storeId), eq(orders.buyerContactId, contactId), deliveredLine()),
        )
        .orderBy(
          desc(sql`coalesce(${orders.deliveredAt}, ${orders.createdAt})`),
          desc(orders.number),
          orderItems.createdAt,
          orderItems.id,
        )
        .limit(1),
    );
    return item;
  }

  coPurchasedVariants(storeId: string, variantId: string) {
    return this.database.forStore(storeId, async (tx) => {
      const anchorOrders = tx
        .select({ id: orders.id })
        .from(orders)
        .innerJoin(
          orderItems,
          and(eq(orderItems.storeId, storeId), eq(orderItems.orderId, orders.id)),
        )
        .where(
          and(eq(orders.storeId, storeId), eq(orderItems.variantId, variantId), deliveredLine()),
        );
      const rows = await tx
        .select({ variantId: orderItems.variantId })
        .from(orderItems)
        .innerJoin(orders, and(eq(orders.storeId, storeId), eq(orders.id, orderItems.orderId)))
        .where(
          and(
            eq(orderItems.storeId, storeId),
            ne(orderItems.variantId, variantId),
            inArray(orderItems.orderId, anchorOrders),
            deliveredLine(),
          ),
        )
        .groupBy(orderItems.variantId)
        .orderBy(desc(sql`count(distinct ${orderItems.orderId})`), orderItems.variantId)
        .limit(8);
      return rows.map((row) => row.variantId);
    });
  }

  items(storeId: string, orderId: string) {
    return this.database.forStore(storeId, (tx) =>
      tx
        .select({
          productName: orderItems.productName,
          variantTitle: orderItems.variantTitle,
          quantity: orderItems.quantity,
          unitPricePoisha: orderItems.unitPricePoisha,
        })
        .from(orderItems)
        .where(and(eq(orderItems.storeId, storeId), eq(orderItems.orderId, orderId)))
        .orderBy(orderItems.variantId, orderItems.id),
    );
  }
}

function deliveredLine() {
  return and(
    inArray(orders.stage, ['delivered', 'partially_delivered']),
    or(
      gt(orderItems.deliveredQuantity, 0),
      and(eq(orders.stage, 'delivered'), isNull(orderItems.deliveredQuantity)),
    ),
  );
}
