import { Inject, Injectable } from '@nestjs/common';
import { and, eq, inArray, sql } from 'drizzle-orm';

import { orders } from '@dakly/db/schema/orders';

import { TenantDatabase } from '../platform/database/tenant-database';
import { historicalSaleOrder, type HistoricalSale } from './historical-sale';

@Injectable()
export class PosSalesRepository {
  constructor(@Inject(TenantDatabase) private readonly database: TenantDatabase) {}

  findByReference(storeId: string, references: string[]) {
    return this.database.forStore(storeId, (tx) =>
      tx
        .select({
          reference: orders.externalRef,
          amountPoisha: orders.itemsSubtotalPoisha,
          phone: orders.recipientPhone,
          soldAt: orders.createdAt,
        })
        .from(orders)
        .where(
          and(
            eq(orders.storeId, storeId),
            eq(orders.source, 'pos_csv'),
            inArray(orders.externalRef, references),
          ),
        ),
    );
  }

  async insert(
    storeId: string,
    sale: HistoricalSale & { reference: string; phone: string | null },
  ) {
    const [inserted] = await this.database.forStore(storeId, (tx) =>
      tx
        .insert(orders)
        .values({
          ...historicalSaleOrder(storeId, sale),
          source: 'pos_csv',
          externalRef: sale.reference,
          recipientPhone: sale.phone,
        })
        .onConflictDoNothing({
          target: [orders.storeId, orders.externalRef],
          where: sql`${orders.externalRef} is not null`,
        })
        .returning({ id: orders.id }),
    );
    return inserted;
  }
}
