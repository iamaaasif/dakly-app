import { Inject, Injectable } from '@nestjs/common';

import type { AuditEntry } from '@dakly/contracts/audit';

import { AuditService } from '../audit/audit.service';
import { Clock } from '../platform/clock';
import { StoreTransaction } from '../platform/database/store-transaction';
import { OrderAdvanceBreakdownRepository } from './order-advance-breakdown.repository';
import { isSyncedOrder } from './order-stage';
import { orderTotalPoisha } from './order-totals';
import { orderError } from './orders.errors';
import { OrdersRepository } from './orders.repository';

const payableStages = ['to_confirm', 'to_pack'];
const payableStatuses = ['cod_pending', 'advance_requested', 'advance_paid'];

export type OrderPaymentTarget = {
  orderId: string;
  number: number;
  totalPoisha: number;
  deliveryChargePoisha: number;
  advancePaidPoisha: number;
};

// The payments feature asks for money through these methods, so an amount is always worked out
// from the order and never taken from a caller's own total.
@Injectable()
export class OrderAdvancesService {
  constructor(
    @Inject(OrdersRepository) private readonly repository: OrdersRepository,
    @Inject(StoreTransaction) private readonly transaction: StoreTransaction,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(OrderAdvanceBreakdownRepository)
    private readonly breakdown: OrderAdvanceBreakdownRepository,
  ) {}

  // Moves a cash-on-delivery order to "waiting for advance" and returns what it can be paid.
  requestAdvance(
    storeId: string,
    orderId: string,
    hasUnreconciledCheckout: () => Promise<boolean>,
    buyerContactId?: string,
  ): Promise<OrderPaymentTarget> {
    return this.transaction.run(storeId, async () => {
      const order = await this.repository.lock(storeId, orderId);
      if (!order || (buyerContactId !== undefined && order.buyerContactId !== buyerContactId))
        throw orderError('ORDER_NOT_FOUND');
      assertAdvanceAvailable(order);
      const canRecoverManualAdvance =
        order.manualAdvancePaidPoisha === null && !(await hasUnreconciledCheckout());
      if (order.manualAdvancePaidPoisha === null && !canRecoverManualAdvance)
        throw orderError('ORDER_ADVANCE_BREAKDOWN_REQUIRED');
      if (order.paymentStatus === 'cod_pending' || canRecoverManualAdvance) {
        await this.repository.updateOrder(storeId, orderId, {
          ...advanceRequestedStatus(order.paymentStatus),
          manualAdvancePaidPoisha: canRecoverManualAdvance ? order.advancePaidPoisha : undefined,
          updatedAt: this.clock.now(),
        });
      }
      return {
        orderId,
        number: order.number,
        totalPoisha: orderTotalPoisha(order),
        deliveryChargePoisha: order.deliveryChargePoisha,
        advancePaidPoisha: order.advancePaidPoisha,
      };
    });
  }

  hasAdvanceBreakdown(storeId: string, orderId: string) {
    return this.breakdown.hasBreakdown(storeId, orderId);
  }

  // Sets the money received so far, so a repeated call changes nothing. An order cancelled while
  // a payment was still in flight shows "refund due" instead of paid.
  recordPaid<TResult>(
    storeId: string,
    orderId: string,
    readPayment: (
      isAdvanceSourceKnown: boolean,
    ) => Promise<{ paidPoisha: number; result: TResult }>,
    actor: AuditEntry['actor'],
  ): Promise<TResult> {
    return this.transaction.run(storeId, async () => {
      const order = await this.repository.lock(storeId, orderId);
      if (!order) throw orderError('ORDER_NOT_FOUND');
      const { paidPoisha, result } = await readPayment(order.manualAdvancePaidPoisha !== null);
      if (order.manualAdvancePaidPoisha === null) return result;
      const paidWithManual = paidPoisha + order.manualAdvancePaidPoisha;
      const total = orderTotalPoisha(order);
      const advancePaidPoisha = Math.min(paidWithManual, total);
      const paymentStatus = paidStatus(order, paidWithManual, total);
      if (order.advancePaidPoisha === advancePaidPoisha && order.paymentStatus === paymentStatus)
        return result;
      await this.repository.updateOrder(storeId, orderId, {
        advancePaidPoisha,
        codAmountPoisha: total - advancePaidPoisha,
        paymentStatus,
        updatedAt: this.clock.now(),
      });
      await this.audit.record(storeId, {
        actor,
        action: 'order.advance_recorded',
        entityType: 'order',
        entityId: orderId,
        before: { state: order.paymentStatus },
        after: { state: paymentStatus, changedFields: ['advancePaidPoisha'] },
      });
      return result;
    });
  }
}

function advanceRequestedStatus(status: string) {
  return status === 'cod_pending' ? { paymentStatus: 'advance_requested' as const } : {};
}

function assertAdvanceAvailable(order: NonNullable<Awaited<ReturnType<OrdersRepository['lock']>>>) {
  if (
    isSyncedOrder(order.source) ||
    !payableStages.includes(order.stage) ||
    !payableStatuses.includes(order.paymentStatus)
  )
    throw orderError('ORDER_NOT_PAYABLE');
}

function paidStatus(
  order: { stage: string; paymentStatus: string; codCollectedPoisha: number | null },
  paidPoisha: number,
  total: number,
) {
  const refundState = ['refund_due', 'refunded'].includes(order.paymentStatus);
  if (order.stage === 'cancelled' || refundState) {
    if (paidPoisha > 0 || (order.codCollectedPoisha ?? 0) > 0) return 'refund_due';
    if (refundState) return 'refunded';
  }
  if (order.codCollectedPoisha !== null) return 'cod_collected';
  if (paidPoisha <= 0) return 'cod_pending';
  return paidPoisha >= total ? 'paid' : 'advance_paid';
}
