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

import { RefundsService, toResponse } from '../payments/refunds.service';
import { newId } from '../platform/database/new-id';
import { StoreTransaction } from '../platform/database/store-transaction';
import { SupportAuditService } from './support-audit.service';
import { SupportService } from './support.service';

type Staff = StaffIdentity & { sessionId: string };

// One finance or super admin staff member refunds without a second approver (D28). The audit row
// is committed with the reservation, before the gateway is called.
@Injectable()
export class AdminRefundService {
  constructor(
    @Inject(SupportService) private readonly support: SupportService,
    @Inject(SupportAuditService) private readonly audit: SupportAuditService,
    @Inject(RefundsService) private readonly refunds: RefundsService,
    @Inject(StoreTransaction) private readonly transaction: StoreTransaction,
  ) {}

  payments(staff: Staff, storeId: string): Promise<RefundablePaymentsResponse> {
    return this.transaction.run(storeId, async () => {
      await this.support.authorizeRefund(storeId, staff);
      return { payments: await this.refunds.billingPayments(storeId) };
    });
  }

  async refund(
    staff: Staff,
    storeId: string,
    input: RefundRequest,
    ip: string,
  ): Promise<RefundResponse> {
    const reserved = await this.transaction.runLocked(storeId, async () => {
      await this.support.authorizeRefund(storeId, staff);
      const replay = await this.refunds.findByKey(storeId, input.idempotencyKey);
      if (replay) return { refund: replay, isNew: false };
      await this.audit.record(storeId, {
        id: input.idempotencyKey,
        actor: { kind: 'staff', staffUserId: staff.id },
        action: 'refund.issued',
        reason: input.reason,
        ip,
        details: { paymentIntentId: input.paymentIntentId, amountPoisha: input.amountPoisha },
        entityType: 'refund',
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
    return reserved.isNew
      ? this.refunds.execute(storeId, reserved.refund)
      : toResponse(reserved.refund);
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
    input: RecordRefundRequest,
    ip: string,
  ): Promise<RefundResponse> {
    return this.transaction.runLocked(storeId, async () => {
      await this.support.authorizeRefund(storeId, staff);
      const replay = await this.refunds.findByKey(storeId, input.idempotencyKey);
      if (replay) return toResponse(replay);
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
        },
        entityType: 'refund',
      });
      return toResponse(await this.refunds.record(storeId, { ...input, staffUserId: staff.id }));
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
      return this.refunds.resolve(storeId, refund, input);
    });
  }
}
