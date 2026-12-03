import { Inject, Injectable } from '@nestjs/common';
import { and, asc, desc, eq, inArray, lte, sql } from 'drizzle-orm';

import type { Database } from '@dakly/db/client';
import { paymentEvents, paymentIntents, refunds } from '@dakly/db/schema/payments';

import { DATABASE } from '../platform/database/database.tokens';
import type { Transaction } from '../platform/database/scoped-transactions';
import { TenantDatabase } from '../platform/database/tenant-database';
import { AppError } from '../platform/errors/app-error';
import { PAYMENT_ERRORS } from './payments.errors';

export type Refund = typeof refunds.$inferSelect;
export type RefundOutcome =
  { kind: 'succeeded' | 'recorded_manually'; gatewayRefundId: string } | { kind: 'failed' };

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

async function lockRefundable(
  tx: Transaction,
  storeId: string,
  paymentIntentId: string,
  amountPoisha: number,
) {
  const [intent] = await tx
    .select()
    .from(paymentIntents)
    .where(and(eq(paymentIntents.storeId, storeId), eq(paymentIntents.id, paymentIntentId)))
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
  if (amountPoisha > left) throw refundError('REFUND_AMOUNT_TOO_HIGH');
  return intent;
}

const refundError = (code: keyof typeof PAYMENT_ERRORS) => new AppError(code, PAYMENT_ERRORS[code]);

@Injectable()
export class RefundsRepository {
  constructor(
    @Inject(TenantDatabase) private readonly database: TenantDatabase,
    @Inject(DATABASE) private readonly global: Database,
  ) {}

  // Staff queue across shops. The definer function returns only ids, amounts and the start time;
  // the refund itself is then read and settled inside the shop.
  async stalledAcrossShops(startedBefore: Date, limit: number) {
    const { rows } = await this.global.execute<{
      store_id: string;
      refund_id: string;
      payment_intent_id: string;
      amount_poisha: string;
      created_at: Date;
    }>(
      sql`select store_id, refund_id, payment_intent_id, amount_poisha, created_at from pending_refunds_before(${startedBefore}, ${limit})`,
    );
    return rows;
  }

  billingPayments(storeId: string, paymentIntentId?: string) {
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
            paymentIntentId ? eq(paymentIntents.id, paymentIntentId) : undefined,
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
      const intent = await lockRefundable(tx, storeId, input.paymentIntentId, input.amountPoisha);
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
        intent.refundedPoisha + (outcome.kind === 'failed' ? 0 : refund.amountPoisha);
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
          gatewayRefundId: outcome.kind === 'failed' ? null : outcome.gatewayRefundId,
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

  // A refund the staff member made in the gateway's own panel: nothing to reserve, so it takes
  // the captured money at once under the same intent lock.
  recordManually(
    storeId: string,
    input: {
      paymentIntentId: string;
      amountPoisha: number;
      reason: string;
      idempotencyKey: string;
      gatewayReference: string;
      staffUserId: string;
      now: Date;
    },
  ): Promise<Refund> {
    return this.database.forStore(storeId, async (tx) => {
      const intent = await lockRefundable(tx, storeId, input.paymentIntentId, input.amountPoisha);
      const refunded = intent.refundedPoisha + input.amountPoisha;
      await tx
        .update(paymentIntents)
        .set({
          refundedPoisha: refunded,
          status: intentStatusAfter(
            intent,
            { kind: 'recorded_manually', gatewayRefundId: '' },
            refunded,
          ),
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
          status: 'recorded_manually',
          gatewayRefundId: input.gatewayReference,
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

  async find(storeId: string, refundId: string): Promise<Refund | undefined> {
    const [refund] = await this.database.forStore(storeId, (tx) =>
      tx
        .select()
        .from(refunds)
        .where(and(eq(refunds.storeId, storeId), eq(refunds.id, refundId))),
    );
    return refund;
  }

  pending(storeId: string, startedBefore: Date): Promise<Refund[]> {
    return this.database.forStore(storeId, (tx) =>
      tx
        .select()
        .from(refunds)
        .where(
          and(
            eq(refunds.storeId, storeId),
            eq(refunds.status, 'pending'),
            lte(refunds.createdAt, startedBefore),
          ),
        )
        .orderBy(asc(refunds.createdAt))
        .limit(PAYMENT_PAGE),
    );
  }

  async subscriptionRefundInvoice(storeId: string, paymentIntentId: string) {
    const [intent] = await this.database.forStore(storeId, (tx) =>
      tx
        .select({
          invoiceId: paymentIntents.invoiceId,
          refundedPoisha: paymentIntents.refundedPoisha,
        })
        .from(paymentIntents)
        .where(
          and(
            eq(paymentIntents.storeId, storeId),
            eq(paymentIntents.id, paymentIntentId),
            eq(paymentIntents.flow, 'billing'),
            eq(paymentIntents.purpose, 'subscription'),
          ),
        ),
    );
    return intent;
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
