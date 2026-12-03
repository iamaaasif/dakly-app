import { Inject, Injectable } from '@nestjs/common';

import type {
  SettlementRecordRefundInput,
  SettlementRefundInput,
} from '@dakly/contracts/admin-reconciliation';
import type { StaffIdentity } from '@dakly/contracts/staff-auth';

import { ReconciliationService } from '../reconciliation/reconciliation.service';
import { AdminRefundService } from './refund.service';

type Staff = StaffIdentity & { sessionId: string };

@Injectable()
export class AdminSettlementRefundService {
  constructor(
    @Inject(ReconciliationService) private readonly reconciliation: ReconciliationService,
    @Inject(AdminRefundService) private readonly refunds: AdminRefundService,
  ) {}

  async payment(staff: Staff, lineId: string) {
    const { storeId, paymentIntentId } = await this.reconciliation.refundTarget(lineId);
    return this.refunds.payments(staff, storeId, paymentIntentId);
  }

  async submit(
    staff: Staff,
    lineId: string,
    input: SettlementRefundInput | SettlementRecordRefundInput,
    ip: string,
  ) {
    const { storeId, paymentIntentId } = await this.reconciliation.refundTarget(lineId);
    const source = { paymentIntentId, settlementLineId: lineId };
    return 'gatewayReference' in input
      ? this.refunds.recordManually(staff, storeId, { ...input, ...source }, ip)
      : this.refunds.refund(staff, storeId, { ...input, ...source }, ip);
  }
}
