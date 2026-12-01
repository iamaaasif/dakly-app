import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, gt, sql } from 'drizzle-orm';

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

  async grantRevision(storeId: string, purchaseId: string): Promise<number | undefined> {
    const [row] = await this.database.forStore(storeId, (tx) =>
      tx
        .select({ revision: aiCreditLedger.revision })
        .from(aiCreditLedger)
        .where(
          and(
            eq(aiCreditLedger.storeId, storeId),
            eq(aiCreditLedger.purchaseId, purchaseId),
            eq(aiCreditLedger.kind, 'grant'),
          ),
        )
        .limit(1),
    );
    return row?.revision;
  }

  async hasSpendAfter(storeId: string, revision: number): Promise<boolean> {
    const [row] = await this.database.forStore(storeId, (tx) =>
      tx
        .select({ id: aiCreditLedger.id })
        .from(aiCreditLedger)
        .where(
          and(
            eq(aiCreditLedger.storeId, storeId),
            eq(aiCreditLedger.kind, 'spend'),
            gt(aiCreditLedger.revision, revision),
          ),
        )
        .limit(1),
    );
    return row !== undefined;
  }

  async insert(storeId: string, entry: NewEntry): Promise<void> {
    await this.database.inTransaction(storeId, (tx) =>
      tx.insert(aiCreditLedger).values({ ...entry, storeId }),
    );
  }
}
