import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq } from 'drizzle-orm';

import type { aiRegressionCaseStatuses } from '@dakly/contracts/ai-regression-cases';
import { aiRegressionCases } from '@dakly/db/schema/ai-regression-cases';

import { TenantDatabase } from '../platform/database/tenant-database';

type NewCase = Pick<
  typeof aiRegressionCases.$inferInsert,
  'messageId' | 'question' | 'language' | 'expectedHandover' | 'ratingReason'
>;

type Decision = Pick<
  typeof aiRegressionCases.$inferInsert,
  'status' | 'question' | 'language' | 'expectedHandover' | 'allowedAmountsTaka'
> & { userId: string; now: Date };

const columns = {
  id: aiRegressionCases.id,
  status: aiRegressionCases.status,
  question: aiRegressionCases.question,
  language: aiRegressionCases.language,
  expectedHandover: aiRegressionCases.expectedHandover,
  allowedAmountsTaka: aiRegressionCases.allowedAmountsTaka,
  ratingReason: aiRegressionCases.ratingReason,
  createdAt: aiRegressionCases.createdAt,
  decidedAt: aiRegressionCases.decidedAt,
};

@Injectable()
export class AiRegressionCasesRepository {
  constructor(@Inject(TenantDatabase) private readonly database: TenantDatabase) {}

  async addPending(storeId: string, newCase: NewCase) {
    await this.database.forStore(storeId, (tx) =>
      tx
        .insert(aiRegressionCases)
        .values({ storeId, ...newCase })
        .onConflictDoNothing(),
    );
  }

  // A reply rated good after a bad rating no longer needs a test. A decided case is kept.
  async removePending(storeId: string, messageId: string) {
    await this.database.forStore(storeId, (tx) =>
      tx
        .delete(aiRegressionCases)
        .where(
          and(
            eq(aiRegressionCases.storeId, storeId),
            eq(aiRegressionCases.messageId, messageId),
            eq(aiRegressionCases.status, 'pending'),
          ),
        ),
    );
  }

  list(storeId: string, status: (typeof aiRegressionCaseStatuses)[number]) {
    return this.database.forStore(storeId, (tx) =>
      tx
        .select(columns)
        .from(aiRegressionCases)
        .where(and(eq(aiRegressionCases.storeId, storeId), eq(aiRegressionCases.status, status)))
        .orderBy(asc(aiRegressionCases.createdAt), asc(aiRegressionCases.id))
        .limit(200),
    );
  }

  async decide(storeId: string, caseId: string, decision: Decision) {
    const { userId, now, ...fields } = decision;
    const [decided] = await this.database.forStore(storeId, (tx) =>
      tx
        .update(aiRegressionCases)
        .set({ ...fields, decidedByUserId: userId, decidedAt: now })
        .where(and(eq(aiRegressionCases.storeId, storeId), eq(aiRegressionCases.id, caseId)))
        .returning({ id: aiRegressionCases.id }),
    );
    return Boolean(decided);
  }
}
