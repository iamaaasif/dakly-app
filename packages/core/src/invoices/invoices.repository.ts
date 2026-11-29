import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, sql } from 'drizzle-orm';

import { invoiceCounters, invoices, plans } from '@dakly/db/schema/billing';
import { stores } from '@dakly/db/schema/stores';

import { TenantDatabase } from '../platform/database/tenant-database';

type NewInvoice = Pick<
  typeof invoices.$inferInsert,
  | 'id'
  | 'number'
  | 'financialYear'
  | 'lines'
  | 'billTo'
  | 'subtotalPoisha'
  | 'vatRateBasisPoints'
  | 'vatPoisha'
  | 'totalPoisha'
  | 'status'
  | 'issuedAt'
  | 'paidAt'
>;

@Injectable()
export class InvoicesRepository {
  constructor(@Inject(TenantDatabase) private readonly tenant: TenantDatabase) {}

  // The counter row is locked by the upsert until the store transaction ends, so two payments
  // in one financial year never get the same number.
  async nextSequence(storeId: string, financialYear: string): Promise<number> {
    const [row] = await this.tenant.forStore(storeId, (tx) =>
      tx
        .insert(invoiceCounters)
        .values({ financialYear, nextNumber: 2 })
        .onConflictDoUpdate({
          target: invoiceCounters.financialYear,
          set: { nextNumber: sql`${invoiceCounters.nextNumber} + 1` },
        })
        .returning({ nextNumber: invoiceCounters.nextNumber }),
    );
    return row!.nextNumber - 1;
  }

  async planName(storeId: string, planId: string): Promise<string> {
    const [row] = await this.tenant.forStore(storeId, (tx) =>
      tx.select({ name: plans.name }).from(plans).where(eq(plans.id, planId)),
    );
    return row!.name;
  }

  async billTo(storeId: string) {
    const [row] = await this.tenant.forStore(storeId, (tx) =>
      tx
        .select({
          name: sql<string>`coalesce(${stores.legalName}, ${stores.name})`,
          email: stores.email,
          address: stores.address,
          vatBin: stores.vatBin,
        })
        .from(stores)
        .where(eq(stores.id, storeId)),
    );
    return row!;
  }

  async insert(storeId: string, invoice: NewInvoice): Promise<void> {
    await this.tenant.forStore(storeId, (tx) =>
      tx.insert(invoices).values({ storeId, ...invoice }),
    );
  }

  list(storeId: string) {
    return this.tenant.forStore(storeId, (tx) =>
      tx
        .select()
        .from(invoices)
        .where(eq(invoices.storeId, storeId))
        .orderBy(desc(invoices.issuedAt))
        .limit(100),
    );
  }

  async find(storeId: string, id: string) {
    const [row] = await this.tenant.forStore(storeId, (tx) =>
      tx
        .select()
        .from(invoices)
        .where(and(eq(invoices.storeId, storeId), eq(invoices.id, id))),
    );
    return row;
  }
}
