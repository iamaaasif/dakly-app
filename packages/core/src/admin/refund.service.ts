import { Inject, Injectable } from '@nestjs/common';

import type {
  PendingRefundsResponse,
  RecordRefundRequest,
  RefundablePaymentsResponse,
  RefundRequest,
  RefundResponse,
  ResolveRefundRequest,
} from '@dakly/contracts/admin-refunds';
import type { StaffIdentity } from '@dakly/contracts/staff-auth';

import { AiCreditsService } from '../ai-credits/ai-credits.service';
import { RefundsService, toResponse } from '../payments/refunds.service';
import { newId } from '../platform/database/new-id';
import { StoreTransaction } from '../platform/database/store-transaction';
import { AppError } from '../platform/errors/app-error';
import { SupportAuditService } from './support-audit.service';
import { supportError } from './support.errors';
import { SupportService } from './support.service';

type Staff = StaffIdentity & { sessionId: string };
type RefundSource = { settlementLineId?: string };

// One finance or super admin staff member refunds without a second approver (D28). The audit row
// is committed with the reservation, before the gateway is called.
@Injectable()
export class AdminRefundService {
  constructor(
    @Inject(SupportService) private readonly support: SupportService,
    @Inject(SupportAuditService) private readonly audit: SupportAuditService,
    @Inject(RefundsService) private readonly refunds: RefundsService,
    @Inject(StoreTransaction) private readonly transaction: StoreTransaction,
    @Inject(AiCreditsService) private readonly aiCredits: AiCreditsService,
  ) {}

  payments(
    staff: Staff,
    storeId: string,
    paymentIntentId?: string,
  ): Promise<RefundablePaymentsResponse> {
    return this.transaction.run(storeId, async () => {
      await this.support.authorizeRefund(storeId, staff);
      const payments = await this.refunds.billingPayments(storeId, paymentIntentId);
      const topUps = await this.aiCredits.refundStatusByIntent(
        storeId,
        payments.map((payment) => payment.id),
      );
      return {
        payments: payments.map((payment) => ({
          ...payment,
          aiTopUp: topUps.get(payment.id) ?? null,
        })),
      };
    });
  }

  async refund(
    staff: Staff,
    storeId: string,
    input: RefundRequest & RefundSource,
    ip: string,
  ): Promise<RefundResponse> {
    const reserved = await this.transaction.runLocked(storeId, async () => {
      await this.support.authorizeRefund(storeId, staff);
      const replay = await this.refunds.findByKey(storeId, input.idempotencyKey);
      if (replay) {
        assertReplaySource(replay, input);
        return { refund: replay, isNew: false };
      }
      await this.audit.record(storeId, {
        id: input.idempotencyKey,
        actor: { kind: 'staff', staffUserId: staff.id },
        action: 'refund.issued',
        reason: input.reason,
        ip,
        details: {
          paymentIntentId: input.paymentIntentId,
          amountPoisha: input.amountPoisha,
          ...(input.settlementLineId ? { settlementLineId: input.settlementLineId } : {}),
        },
        entityType: 'refund',
      });
      // Taking the credits back and reserving the money commit together, or neither does.
      await this.aiCredits.takeBackForRefund(storeId, {
        paymentIntentId: input.paymentIntentId,
        amountPoisha: input.amountPoisha,
        refundKey: input.idempotencyKey,
      });
      const refund = await this.refunds.reserve(storeId, {
        paymentIntentId: input.paymentIntentId,
        amountPoisha: input.amountPoisha,
        reason: input.reason,
        idempotencyKey: input.idempotencyKey,
        staffUserId: staff.id,
      });
      return { refund, isNew: true };
    });
    // A retry returns what the first call saved; only the first call talks to the gateway.
    if (!reserved.isNew) {
      await this.finishTopUpRefund(storeId, reserved.refund);
      return toResponse(reserved.refund);
    }
    try {
      const result = await this.refunds.execute(storeId, reserved.refund);
      await this.finishTopUpRefund(storeId, { ...reserved.refund, status: result.status });
      return result;
    } catch (error) {
      // The gateway refused, so the money stays with the shop and so do the credits.
      if (error instanceof AppError)
        await this.aiCredits.releaseRefund(
          storeId,
          reserved.refund.paymentIntentId,
          reserved.refund.idempotencyKey,
        );
      throw error;
    }
  }

  // A refund the gateway has paid out gets its credit note. A still-pending one waits.
  private async finishTopUpRefund(
    storeId: string,
    refund: { status: RefundResponse['status']; paymentIntentId: string },
  ): Promise<void> {
    if (refund.status === 'succeeded' || refund.status === 'recorded_manually')
      await this.aiCredits.completeRefund(storeId, refund.paymentIntentId);
  }

  pending(staff: Staff, storeId: string): Promise<PendingRefundsResponse> {
    return this.transaction.run(storeId, async () => {
      await this.support.authorizeRefund(storeId, staff);
      return { refunds: await this.refunds.pending(storeId) };
    });
  }

  // For a gateway with no refund API: the refund was made in its panel and is recorded here.
  recordManually(
    staff: Staff,
    storeId: string,
    input: RecordRefundRequest & RefundSource,
    ip: string,
  ): Promise<RefundResponse> {
    return this.transaction.runLocked(storeId, async () => {
      await this.support.authorizeRefund(storeId, staff);
      const replay = await this.refunds.findByKey(storeId, input.idempotencyKey);
      if (replay) {
        assertReplaySource(replay, input);
        return toResponse(replay);
      }
      await this.audit.record(storeId, {
        id: input.idempotencyKey,
        actor: { kind: 'staff', staffUserId: staff.id },
        action: 'refund.recorded_manually',
        reason: input.reason,
        ip,
        details: {
          paymentIntentId: input.paymentIntentId,
          amountPoisha: input.amountPoisha,
          gatewayReference: input.gatewayReference,
          ...(input.settlementLineId ? { settlementLineId: input.settlementLineId } : {}),
        },
        entityType: 'refund',
      });
      await this.aiCredits.takeBackForRefund(storeId, {
        paymentIntentId: input.paymentIntentId,
        amountPoisha: input.amountPoisha,
        refundKey: input.idempotencyKey,
      });
      const refund = await this.refunds.record(storeId, { ...input, staffUserId: staff.id });
      await this.aiCredits.completeRefund(storeId, refund.paymentIntentId);
      return toResponse(refund);
    });
  }

  resolve(call: {
    staff: Staff;
    storeId: string;
    refundId: string;
    input: ResolveRefundRequest;
    ip: string;
  }): Promise<RefundResponse> {
    const { staff, storeId, refundId, input, ip } = call;
    return this.transaction.runLocked(storeId, async () => {
      await this.support.authorizeRefund(storeId, staff);
      const refund = await this.refunds.requirePending(storeId, refundId);
      await this.audit.record(storeId, {
        id: newId(),
        actor: { kind: 'staff', staffUserId: staff.id },
        action: `refund.resolved_${input.outcome}`,
        reason: input.reason,
        ip,
        details: { refundId, amountPoisha: refund.amountPoisha },
        entityType: 'refund',
      });
      const settled = await this.refunds.resolve(storeId, refund, input);
      if (input.outcome === 'refunded')
        await this.aiCredits.completeRefund(storeId, refund.paymentIntentId);
      else
        await this.aiCredits.releaseRefund(storeId, refund.paymentIntentId, refund.idempotencyKey);
      return settled;
    });
  }
}

function assertReplaySource(
  replay: { paymentIntentId: string },
  input: RefundRequest & RefundSource,
) {
  if (input.settlementLineId && replay.paymentIntentId !== input.paymentIntentId)
    throw supportError('REFUND_KEY_CONFLICT');
}
