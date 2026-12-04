import { Injectable } from '@nestjs/common';
import { and, eq, or } from 'drizzle-orm';

import { paymentEvents, paymentIntents, refunds } from '@dakly/db/schema/payments';

import type { Transaction } from '../platform/database/scoped-transactions';
import { TenantDatabase } from '../platform/database/tenant-database';
import { AppError } from '../platform/errors/app-error';
import { PAYMENT_ERRORS } from './payments.errors';
import type { Refund } from './refunds.repository';

export type ShopRefundRecord = {
  orderId: string;
  paymentIntentId: string;
  amountPoisha: number;
  idempotencyKey: string;
  gatewayReference: string;
  reason: string;
  userId: string;
  approvedWithTwoFactor: boolean;
};

const refundError = (code: keyof typeof PAYMENT_ERRORS) => new AppError(code, PAYMENT_ERRORS[code]);

function matchesRefund(refund: Refund, input: ShopRefundRecord) {
  return (
    refund.paymentIntentId === input.paymentIntentId &&
    refund.idempotencyKey === input.idempotencyKey &&
    refund.amountPoisha === input.amountPoisha &&
    refund.reason === input.reason &&
    refund.gatewayRefundId === input.gatewayReference
  );
}

async function lockShopPayment(tx: Transaction, storeId: string, input: ShopRefundRecord) {
  const [intent] = await tx
    .select()
    .from(paymentIntents)
    .where(
      and(
        eq(paymentIntents.storeId, storeId),
        eq(paymentIntents.id, input.paymentIntentId),
        eq(paymentIntents.orderId, input.orderId),
      ),
    )
    .for('update');
  if (!intent) throw refundError('PAYMENT_LINK_NOT_FOUND');
  if (intent.flow !== 'shop' || intent.gateway !== 'nagad' || intent.isSandbox)
    throw refundError('SHOP_PAYMENT_NOT_REFUNDABLE');
  return intent;
}

async function findRecordedRefund(tx: Transaction, storeId: string, input: ShopRefundRecord) {
  const [previous, ...duplicates] = await tx
    .select({ refund: refunds, orderId: paymentIntents.orderId })
    .from(refunds)
    .innerJoin(
      paymentIntents,
      and(
        eq(paymentIntents.storeId, refunds.storeId),
        eq(paymentIntents.id, refunds.paymentIntentId),
      ),
    )
    .where(
      and(
        eq(refunds.storeId, storeId),
        or(
          eq(refunds.idempotencyKey, input.idempotencyKey),
          and(
            eq(paymentIntents.flow, 'shop'),
            eq(paymentIntents.gateway, 'nagad'),
            eq(refunds.gatewayRefundId, input.gatewayReference),
          ),
        ),
      ),
    )
    .limit(2);
  if (previous) {
    if (
      duplicates.length ||
      previous.orderId !== input.orderId ||
      !matchesRefund(previous.refund, input)
    )
      throw refundError('REFUND_REQUEST_CONFLICT');
    return previous.refund;
  }
}

@Injectable()
export class ShopRefundsRepository {
  constructor(private readonly database: TenantDatabase) {}

  async alreadyApproved(storeId: string, input: ShopRefundRecord) {
    const refund = await this.database.forStore(storeId, (tx) =>
      findRecordedRefund(tx, storeId, input),
    );
    return refund?.isApprovedWithTwoFactor === true && refund.requestedByUserId === input.userId;
  }

  record(storeId: string, input: ShopRefundRecord, now: Date) {
    return this.database.forStore(storeId, async (tx) => {
      const intent = await lockShopPayment(tx, storeId, input);
      const previous = await findRecordedRefund(tx, storeId, input);
      if (previous) return { refund: previous, recorded: false };

      const captured = intent.verifiedAmountPoisha ?? 0;
      const totalRefunded = intent.refundedPoisha + input.amountPoisha;
      if (!['succeeded', 'partially_refunded', 'refunded'].includes(intent.status) || captured <= 0)
        throw refundError('SHOP_PAYMENT_NOT_REFUNDABLE');
      if (totalRefunded + intent.reservedRefundPoisha > captured)
        throw refundError('REFUND_AMOUNT_TOO_HIGH');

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
          isApprovedWithTwoFactor: input.approvedWithTwoFactor,
          requestedByUserId: input.userId,
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoNothing({ target: [refunds.storeId, refunds.idempotencyKey] })
        .returning();
      if (!refund) throw refundError('REFUND_REQUEST_CONFLICT');
      const status = totalRefunded === captured ? 'refunded' : 'partially_refunded';
      await tx
        .update(paymentIntents)
        .set({ refundedPoisha: totalRefunded, status, updatedAt: now })
        .where(and(eq(paymentIntents.storeId, storeId), eq(paymentIntents.id, intent.id)));
      await tx.insert(paymentEvents).values({
        storeId,
        paymentIntentId: intent.id,
        kind: 'refund_result',
        fromStatus: intent.status,
        toStatus: status,
        gateway: 'nagad',
        eventPayload: { refundId: refund.id, outcome: refund.status },
        createdAt: now,
      });
      return { refund, recorded: true };
    });
  }
}
