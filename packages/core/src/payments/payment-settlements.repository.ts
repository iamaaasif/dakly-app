import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, gt, inArray, isNotNull, isNull, sql } from 'drizzle-orm';

import { gatewaySettlementLines, paymentIntents } from '@dakly/db/schema/payments';

import { TenantDatabase } from '../platform/database/tenant-database';

const lines = gatewaySettlementLines;
const exactReference = and(
  eq(lines.gateway, paymentIntents.gateway),
  eq(lines.gatewayTransactionId, paymentIntents.gatewayTransactionId),
);

function unconfirmedBilling(storeId: string) {
  return and(
    eq(paymentIntents.storeId, storeId),
    eq(paymentIntents.flow, 'billing'),
    eq(paymentIntents.isSandbox, false),
    isNull(paymentIntents.settledAt),
    isNotNull(paymentIntents.succeededAt),
  );
}

@Injectable()
export class PaymentSettlementsRepository {
  constructor(@Inject(TenantDatabase) private readonly database: TenantDatabase) {}

  candidates(storeId: string, after: string | null, limit: number) {
    return this.database.forStore(storeId, (tx) =>
      tx
        .select({
          lineId: lines.id,
          amountPoisha: lines.amountPoisha,
          verifiedAmountPoisha: paymentIntents.verifiedAmountPoisha,
        })
        .from(lines)
        .innerJoin(paymentIntents, exactReference)
        .where(
          and(
            unconfirmedBilling(storeId),
            eq(lines.status, 'unmatched'),
            after ? gt(lines.id, after) : undefined,
          ),
        )
        .orderBy(asc(lines.id))
        .limit(limit),
    );
  }

  async confirmManually(
    storeId: string,
    paymentIntentId: string,
    line: Pick<typeof lines.$inferSelect, 'id' | 'gateway' | 'amountPoisha'>,
    now: Date,
  ): Promise<boolean> {
    const changed = await this.database.forStore(storeId, (tx) =>
      tx
        .update(paymentIntents)
        .set({ settledAt: now, updatedAt: now })
        .where(
          and(
            unconfirmedBilling(storeId),
            eq(paymentIntents.id, paymentIntentId),
            eq(paymentIntents.gateway, line.gateway),
            eq(paymentIntents.verifiedAmountPoisha, line.amountPoisha),
            sql`not settlement_reference_conflicts(${line.id}, ${paymentIntentId})`,
          ),
        )
        .returning({ id: paymentIntents.id }),
    );
    return changed.length === 1;
  }

  async match(storeId: string, ids: string[], now: Date) {
    await this.database.forStore(storeId, async (tx) => {
      const exactUnmatched = and(
        inArray(lines.id, ids),
        eq(lines.status, 'unmatched'),
        exactReference,
        eq(lines.amountPoisha, paymentIntents.verifiedAmountPoisha),
      );
      // Staff and the worker both take the payment lock before changing the settlement line.
      const payments = await tx
        .select({ id: paymentIntents.id })
        .from(paymentIntents)
        .innerJoin(lines, exactUnmatched)
        .where(unconfirmedBilling(storeId))
        .orderBy(asc(paymentIntents.id))
        .for('no key update', { of: paymentIntents });
      if (payments.length === 0) return;

      const matched = await tx
        .update(lines)
        .set({
          status: 'matched',
          paymentIntentId: paymentIntents.id,
          matchedAt: now,
          updatedAt: now,
        })
        .from(paymentIntents)
        .where(
          and(
            exactUnmatched,
            inArray(
              paymentIntents.id,
              payments.map(({ id }) => id),
            ),
          ),
        )
        .returning({ intentId: paymentIntents.id });
      if (matched.length === 0) return;
      await tx
        .update(paymentIntents)
        .set({ settledAt: now, updatedAt: now })
        .where(
          and(
            eq(paymentIntents.storeId, storeId),
            inArray(
              paymentIntents.id,
              matched.map(({ intentId }) => intentId),
            ),
          ),
        );
    });
  }
}
