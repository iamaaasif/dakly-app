import { Inject, Injectable } from '@nestjs/common';

import type {
  PendingRefund,
  StalledRefund,
  RefundablePayment,
  RefundResponse,
  ResolveRefundRequest,
} from '@dakly/contracts/admin-refunds';
import type { PaymentDriver } from '@dakly/providers/payment/payment-driver';

import { InvoicesService } from '../invoices/invoices.service';
import { Clock } from '../platform/clock';
import { hasDatabaseTransactionScope } from '../platform/database/scoped-transactions';
import { StoreTransaction } from '../platform/database/store-transaction';
import { AppError } from '../platform/errors/app-error';
import { PAYMENT_DRIVERS } from './payment-drivers';
import { PAYMENT_ERRORS } from './payments.errors';
import { RefundsRepository, type Refund, type RefundOutcome } from './refunds.repository';

// The driver gives up after 10 seconds; the rest is margin for a slow retry or a stuck worker.
const STALLED_QUEUE_PAGE = 200;
const GATEWAY_CALL_LIMIT_MS = 10 * 60_000;

// Refunds of Dakly's own billing payments, issued by staff. The caller reserves inside its own
// transaction (with the staff audit row first), then calls `execute` outside any transaction.
@Injectable()
export class RefundsService {
  constructor(
    @Inject(RefundsRepository) private readonly repository: RefundsRepository,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(PAYMENT_DRIVERS) private readonly drivers: readonly PaymentDriver[],
    @Inject(StoreTransaction) private readonly transaction: StoreTransaction,
    @Inject(InvoicesService) private readonly invoices: InvoicesService,
  ) {}

  async billingPayments(
    storeId: string,
    paymentIntentId?: string,
  ): Promise<Omit<RefundablePayment, 'aiTopUp'>[]> {
    const rows = await this.repository.billingPayments(storeId, paymentIntentId);
    return rows.map((row) => {
      const paid = row.paidPoisha ?? 0;
      return {
        id: row.id,
        gateway: row.gateway,
        gatewayTransactionId: row.gatewayTransactionId,
        status: row.status,
        paidPoisha: paid,
        refundedPoisha: row.refundedPoisha,
        refundablePoisha: paid - row.refundedPoisha - row.reservedRefundPoisha,
        succeededAt: row.succeededAt?.toISOString() ?? null,
      };
    });
  }

  record(
    storeId: string,
    input: {
      paymentIntentId: string;
      amountPoisha: number;
      reason: string;
      idempotencyKey: string;
      gatewayReference: string;
      staffUserId: string;
    },
  ) {
    return this.transaction.run(storeId, async () => {
      const refund = await this.repository.recordManually(storeId, {
        ...input,
        now: this.clock.now(),
      });
      await this.issueSubscriptionCreditNote(storeId, refund);
      return refund;
    });
  }

  async pending(storeId: string): Promise<PendingRefund[]> {
    return (await this.repository.pending(storeId, this.settleableBefore())).map((refund) => ({
      id: refund.id,
      paymentIntentId: refund.paymentIntentId,
      amountPoisha: refund.amountPoisha,
      reason: refund.reason,
      createdAt: refund.createdAt.toISOString(),
    }));
  }

  async stalledAcrossShops(): Promise<StalledRefund[]> {
    const rows = await this.repository.stalledAcrossShops(
      this.settleableBefore(),
      STALLED_QUEUE_PAGE,
    );
    return rows.map((row) => ({
      storeId: row.store_id,
      refundId: row.refund_id,
      paymentIntentId: row.payment_intent_id,
      amountPoisha: Number(row.amount_poisha),
      createdAt: new Date(row.created_at).toISOString(),
    }));
  }

  // A pending refund younger than this may still have its gateway call running. Settling it by
  // hand then could release money the gateway is about to refund.
  private settleableBefore(): Date {
    return new Date(this.clock.now().getTime() - GATEWAY_CALL_LIMIT_MS);
  }

  // The gateway said nothing, so staff look at its panel and say what happened. Only a pending
  // refund whose gateway call has had time to finish can be settled this way.
  async requirePending(storeId: string, refundId: string): Promise<Refund> {
    const refund = await this.repository.find(storeId, refundId);
    if (!refund) throw new AppError('REFUND_NOT_FOUND', PAYMENT_ERRORS.REFUND_NOT_FOUND);
    if (refund.status !== 'pending')
      throw new AppError('REFUND_NOT_PENDING', PAYMENT_ERRORS.REFUND_NOT_PENDING);
    if (refund.createdAt > this.settleableBefore())
      throw new AppError('REFUND_STILL_RUNNING', PAYMENT_ERRORS.REFUND_STILL_RUNNING);
    return refund;
  }

  async resolve(storeId: string, refund: Refund, input: ResolveRefundRequest) {
    const outcome =
      input.outcome === 'refunded'
        ? ({ kind: 'recorded_manually', gatewayRefundId: input.gatewayReference } as const)
        : ({ kind: 'failed' } as const);
    const settled = await this.settleRefund(storeId, refund.id, outcome);
    // The gateway call finished and settled it first, so this answer did not change anything.
    if (settled.status !== outcome.kind)
      throw new AppError('REFUND_NOT_PENDING', PAYMENT_ERRORS.REFUND_NOT_PENDING);
    return toResponse(settled);
  }

  findByKey(storeId: string, idempotencyKey: string) {
    return this.repository.findByKey(storeId, idempotencyKey);
  }

  reserve(
    storeId: string,
    input: {
      paymentIntentId: string;
      amountPoisha: number;
      reason: string;
      idempotencyKey: string;
      staffUserId: string;
    },
  ) {
    return this.repository.reserve(storeId, { ...input, now: this.clock.now() });
  }

  // A thrown gateway error is an unknown outcome: the amount stays reserved and the refund stays
  // pending until reconciliation decides it. Only a clear answer settles it.
  async execute(storeId: string, refund: Refund): Promise<RefundResponse> {
    if (hasDatabaseTransactionScope())
      throw new AppError('PAYMENT_INSIDE_TRANSACTION', PAYMENT_ERRORS.PAYMENT_INSIDE_TRANSACTION);
    const intent = await this.repository.paymentForRefund(storeId, refund);
    const driver = this.drivers.find((candidate) => candidate.gateway === intent?.gateway);
    if (!intent?.gatewayPaymentId || !intent.gatewayTransactionId || !driver)
      return this.fail(storeId, refund, 'REFUND_PAYMENT_NOT_REFUNDABLE');
    let result: Awaited<ReturnType<PaymentDriver['refund']>>;
    try {
      result = await driver.refund(
        {
          gatewayPaymentId: intent.gatewayPaymentId,
          gatewayTransactionId: intent.gatewayTransactionId,
          amountPoisha: refund.amountPoisha,
          reason: refund.reason,
        },
        { flow: 'billing' },
      );
    } catch {
      return toResponse(refund);
    }
    if (result.status === 'succeeded') {
      const settled = await this.settleRefund(storeId, refund.id, {
        kind: 'succeeded',
        gatewayRefundId: result.gatewayRefundId,
      });
      return toResponse(settled);
    }
    return this.fail(
      storeId,
      refund,
      result.status === 'unsupported' ? 'REFUND_GATEWAY_UNSUPPORTED' : 'REFUND_REJECTED',
    );
  }

  private settleRefund(storeId: string, refundId: string, outcome: RefundOutcome) {
    return this.transaction.run(storeId, async () => {
      const refund = await this.repository.settle(storeId, refundId, outcome, this.clock.now());
      if (refund.status === 'succeeded' || refund.status === 'recorded_manually')
        await this.issueSubscriptionCreditNote(storeId, refund);
      return refund;
    });
  }

  private async issueSubscriptionCreditNote(storeId: string, refund: Refund) {
    const payment = await this.repository.subscriptionRefundInvoice(
      storeId,
      refund.paymentIntentId,
    );
    if (!payment?.invoiceId) return;
    await this.invoices.issueSubscriptionRefundNote(storeId, {
      refundId: refund.id,
      invoiceId: payment.invoiceId,
      amountPoisha: refund.amountPoisha,
      refundedPoisha: payment.refundedPoisha,
    });
  }

  private async fail(
    storeId: string,
    refund: Refund,
    code: keyof typeof PAYMENT_ERRORS,
  ): Promise<never> {
    await this.repository.settle(storeId, refund.id, { kind: 'failed' }, this.clock.now());
    throw new AppError(code, PAYMENT_ERRORS[code]);
  }
}

export function toResponse(refund: Refund): RefundResponse {
  return {
    id: refund.id,
    status: refund.status,
    amountPoisha: refund.amountPoisha,
    gatewayRefundId: refund.gatewayRefundId,
  };
}
