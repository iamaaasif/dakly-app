import { Inject, Injectable } from '@nestjs/common';

import type {
  SettlementManualMatchInput,
  SettlementRecordRefundInput,
  SettlementRefundInput,
} from '@dakly/contracts/admin-reconciliation';
import type { StaffIdentity } from '@dakly/contracts/staff-auth';

import { newId } from '../platform/database/new-id';
import { StoreTransaction } from '../platform/database/store-transaction';
import { ReconciliationService } from '../reconciliation/reconciliation.service';
import { AdminRefundService } from './refund.service';
import { SupportService } from './support.service';

type Staff = StaffIdentity & { sessionId: string };

@Injectable()
export class AdminSettlementService {
  constructor(
    @Inject(ReconciliationService) private readonly reconciliation: ReconciliationService,
    @Inject(AdminRefundService) private readonly refunds: AdminRefundService,
    @Inject(SupportService) private readonly support: SupportService,
    @Inject(StoreTransaction) private readonly transaction: StoreTransaction,
  ) {}

  async match(staff: Staff, lineId: string, change: SettlementManualMatchInput, ip: string) {
    const { storeId, line } = await this.reconciliation.matchTarget(lineId, change.paymentIntentId);
    return this.transaction.runLocked(storeId, async () => {
      await this.support.authorizeReconciliationMatch(storeId, staff);
      return this.reconciliation.match(storeId, line, {
        auditId: newId(),
        staffUserId: staff.id,
        change,
        ip,
      });
    });
  }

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
