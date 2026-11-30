import { Inject, Injectable } from '@nestjs/common';
import { desc, eq, sql } from 'drizzle-orm';

import { aiCreditLedger } from '@dakly/db/schema/ai-credits';

import { TenantDatabase } from '../platform/database/tenant-database';

type NewEntry = Pick<
  typeof aiCreditLedger.$inferInsert,
  'revision' | 'kind' | 'quantityDelta' | 'balanceAfter' | 'purchaseId' | 'idempotencyKey'
>;

@Injectable()
export class AiCreditLedgerRepository {
  constructor(@Inject(TenantDatabase) private readonly database: TenantDatabase) {}

  // Joins the caller's transaction, so the lock lasts until that transaction ends.
  async lock(storeId: string): Promise<void> {
    await this.database.inTransaction(storeId, (tx) =>
      tx.execute(
        sql`select pg_advisory_xact_lock(hashtextextended(${`ai-credits:${storeId}`}, 0))`,
      ),
    );
  }

  async latest(storeId: string) {
    const [row] = await this.database.forStore(storeId, (tx) =>
      tx
        .select({
          revision: aiCreditLedger.revision,
          balanceAfter: aiCreditLedger.balanceAfter,
        })
        .from(aiCreditLedger)
        .where(eq(aiCreditLedger.storeId, storeId))
        .orderBy(desc(aiCreditLedger.revision))
        .limit(1),
    );
    return row;
  }

  async insert(storeId: string, entry: NewEntry): Promise<void> {
    await this.database.inTransaction(storeId, (tx) =>
      tx.insert(aiCreditLedger).values({ ...entry, storeId }),
    );
  }
}
