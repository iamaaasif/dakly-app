import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';

import { paymentEvents, paymentIntents, refunds } from '@dakly/db/schema/payments';

import { TenantDatabase } from '../platform/database/tenant-database';
import { AppError } from '../platform/errors/app-error';
import { PAYMENT_ERRORS } from './payments.errors';

export type Refund = typeof refunds.$inferSelect;
export type RefundOutcome = { kind: 'succeeded'; gatewayRefundId: string } | { kind: 'failed' };

const refundableStatuses = ['succeeded', 'partially_refunded'] as const;
const PAYMENT_PAGE = 50;

function intentStatusAfter(
  intent: typeof paymentIntents.$inferSelect,
  outcome: RefundOutcome,
  refunded: number,
): (typeof paymentIntents.$inferSelect)['status'] {
  if (outcome.kind === 'failed') return intent.status;
  return refunded === intent.verifiedAmountPoisha ? 'refunded' : 'partially_refunded';
}

function requestedEvent(
  storeId: string,
  intent: typeof paymentIntents.$inferSelect,
  refund: Refund,
  input: { staffUserId: string; now: Date },
): typeof paymentEvents.$inferInsert {
  return {
    storeId,
    paymentIntentId: intent.id,
    kind: 'refund_requested',
    gateway: intent.gateway === 'manual' ? null : intent.gateway,
    eventPayload: { refundId: refund.id, staffUserId: input.staffUserId },
    createdAt: input.now,
  };
}

const refundError = (code: keyof typeof PAYMENT_ERRORS) => new AppError(code, PAYMENT_ERRORS[code]);

@Injectable()
export class RefundsRepository {
  constructor(@Inject(TenantDatabase) private readonly database: TenantDatabase) {}

  billingPayments(storeId: string) {
    return this.database.forStore(storeId, (tx) =>
      tx
        .select({
          id: paymentIntents.id,
          gateway: paymentIntents.gateway,
          gatewayTransactionId: paymentIntents.gatewayTransactionId,
          status: paymentIntents.status,
          paidPoisha: paymentIntents.verifiedAmountPoisha,
          refundedPoisha: paymentIntents.refundedPoisha,
          reservedRefundPoisha: paymentIntents.reservedRefundPoisha,
          succeededAt: paymentIntents.succeededAt,
        })
        .from(paymentIntents)
        .where(
          and(
            eq(paymentIntents.storeId, storeId),
            eq(paymentIntents.flow, 'billing'),
            inArray(paymentIntents.status, [...refundableStatuses, 'refunded']),
          ),
        )
        .orderBy(desc(paymentIntents.succeededAt), desc(paymentIntents.id))
        .limit(PAYMENT_PAGE),
    );
  }

  async findByKey(storeId: string, idempotencyKey: string): Promise<Refund | undefined> {
    const [refund] = await this.database.forStore(storeId, (tx) =>
      tx
        .select()
        .from(refunds)
        .where(and(eq(refunds.storeId, storeId), eq(refunds.idempotencyKey, idempotencyKey))),
    );
    return refund;
  }

  // The intent row lock is the one lock every refund of a payment takes (see the refund protocol
  // in the payments feature doc), so two staff members cannot both claim the last of the money.
  reserve(
    storeId: string,
    input: {
      paymentIntentId: string;
      amountPoisha: number;
      reason: string;
      idempotencyKey: string;
      staffUserId: string;
      now: Date;
    },
  ): Promise<Refund> {
    return this.database.forStore(storeId, async (tx) => {
      const [intent] = await tx
        .select()
        .from(paymentIntents)
        .where(
          and(eq(paymentIntents.storeId, storeId), eq(paymentIntents.id, input.paymentIntentId)),
        )
        .for('update');
      if (
        !intent ||
        intent.flow !== 'billing' ||
        intent.isSandbox ||
        !refundableStatuses.some((status) => status === intent.status)
      )
        throw refundError('REFUND_PAYMENT_NOT_REFUNDABLE');
      const left =
        (intent.verifiedAmountPoisha ?? 0) - intent.refundedPoisha - intent.reservedRefundPoisha;
      if (input.amountPoisha > left) throw refundError('REFUND_AMOUNT_TOO_HIGH');
      await tx
        .update(paymentIntents)
        .set({
          reservedRefundPoisha: sql`${paymentIntents.reservedRefundPoisha} + ${input.amountPoisha}`,
          updatedAt: input.now,
        })
        .where(eq(paymentIntents.id, intent.id));
      const [refund] = await tx
        .insert(refunds)
        .values({
          storeId,
          paymentIntentId: intent.id,
          amountPoisha: input.amountPoisha,
          reason: input.reason,
          status: 'pending',
          idempotencyKey: input.idempotencyKey,
          createdAt: input.now,
          updatedAt: input.now,
        })
        .returning();
      if (!refund) throw refundError('REFUND_PAYMENT_NOT_REFUNDABLE');
      await tx.insert(paymentEvents).values(requestedEvent(storeId, intent, refund, input));
      return refund;
    });
  }

  // Moves the reserved amount to refunded or releases it. A refund that already settled is
  // returned as it is, so a repeated call changes nothing.
  settle(storeId: string, refundId: string, outcome: RefundOutcome, now: Date): Promise<Refund> {
    return this.database.forStore(storeId, async (tx) => {
      const [refund] = await tx
        .select()
        .from(refunds)
        .where(and(eq(refunds.storeId, storeId), eq(refunds.id, refundId)))
        .for('update');
      if (!refund) throw refundError('REFUND_PAYMENT_NOT_REFUNDABLE');
      if (refund.status !== 'pending') return refund;
      const [intent] = await tx
        .select()
        .from(paymentIntents)
        .where(eq(paymentIntents.id, refund.paymentIntentId))
        .for('update');
      if (!intent) throw refundError('REFUND_PAYMENT_NOT_REFUNDABLE');
      const refunded =
        intent.refundedPoisha + (outcome.kind === 'succeeded' ? refund.amountPoisha : 0);
      await tx
        .update(paymentIntents)
        .set({
          refundedPoisha: refunded,
          reservedRefundPoisha: intent.reservedRefundPoisha - refund.amountPoisha,
          status: intentStatusAfter(intent, outcome, refunded),
          updatedAt: now,
        })
        .where(eq(paymentIntents.id, intent.id));
      const [settled] = await tx
        .update(refunds)
        .set({
          status: outcome.kind,
          gatewayRefundId: outcome.kind === 'succeeded' ? outcome.gatewayRefundId : null,
          updatedAt: now,
        })
        .where(eq(refunds.id, refund.id))
        .returning();
      await tx.insert(paymentEvents).values({
        storeId,
        paymentIntentId: intent.id,
        kind: 'refund_result',
        fromStatus: intent.status,
        toStatus: outcome.kind === 'failed' ? intent.status : undefined,
        eventPayload: { refundId: refund.id, outcome: outcome.kind },
        createdAt: now,
      });
      if (!settled) throw refundError('REFUND_PAYMENT_NOT_REFUNDABLE');
      return settled;
    });
  }

  async paymentForRefund(storeId: string, refund: Refund) {
    const [intent] = await this.database.forStore(storeId, (tx) =>
      tx
        .select({
          gateway: paymentIntents.gateway,
          gatewayPaymentId: paymentIntents.gatewayPaymentId,
          gatewayTransactionId: paymentIntents.gatewayTransactionId,
        })
        .from(paymentIntents)
        .where(eq(paymentIntents.id, refund.paymentIntentId)),
    );
    return intent;
  }
}
