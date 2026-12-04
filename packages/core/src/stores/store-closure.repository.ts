import { Inject, Injectable } from '@nestjs/common';
import { and, eq, gt, sql } from 'drizzle-orm';

import { stores } from '@dakly/db/schema/stores';

import { TenantDatabase } from '../platform/database/tenant-database';

@Injectable()
export class StoreClosureRepository {
  constructor(@Inject(TenantDatabase) private readonly tenant: TenantDatabase) {}

  async find(storeId: string) {
    const [row] = await this.tenant.forStore(storeId, (tx) =>
      tx
        .select({
          name: stores.name,
          status: stores.status,
          deleteAfter: stores.deleteAfter,
          suspendedReason: stores.suspendedReason,
        })
        .from(stores)
        .where(eq(stores.id, storeId)),
    );
    return row;
  }

  async markClosing(storeId: string, deleteAfter: Date, now: Date) {
    const rows = await this.tenant.forStore(storeId, (tx) =>
      tx
        .update(stores)
        .set({ status: 'closing', deleteAfter, updatedAt: now })
        .where(and(eq(stores.id, storeId), eq(stores.status, 'active')))
        .returning({ id: stores.id }),
    );
    return rows.length === 1;
  }

  // Only a store still inside its 30 days can come back.
  async markActive(storeId: string, now: Date) {
    const rows = await this.tenant.forStore(storeId, (tx) =>
      tx
        .update(stores)
        .set({
          status: 'active',
          deleteAfter: null,
          updatedAt: now,
          settings: sql`jsonb_set(${stores.settings}, '{workInvalidBefore}', to_jsonb(${now.toISOString()}::text))`,
        })
        .where(
          and(eq(stores.id, storeId), eq(stores.status, 'closing'), gt(stores.deleteAfter, now)),
        )
        .returning({ id: stores.id }),
    );
    return rows.length === 1;
  }
}
