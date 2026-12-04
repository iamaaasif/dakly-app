import { Injectable } from '@nestjs/common';
import { and, eq, isNotNull } from 'drizzle-orm';

import { orders } from '@dakly/db/schema/orders';

import { TenantDatabase } from '../platform/database/tenant-database';

@Injectable()
export class OrderAdvanceBreakdownRepository {
  constructor(private readonly database: TenantDatabase) {}

  async hasBreakdown(storeId: string, orderId: string) {
    const [order] = await this.database.forStore(storeId, (tx) =>
      tx
        .select({ id: orders.id })
        .from(orders)
        .where(
          and(
            eq(orders.storeId, storeId),
            eq(orders.id, orderId),
            isNotNull(orders.manualAdvancePaidPoisha),
          ),
        ),
    );
    return Boolean(order);
  }
}
