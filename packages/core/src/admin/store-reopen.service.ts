import { Inject, Injectable } from '@nestjs/common';

import type { ReopenStoreInput } from '@dakly/contracts/admin-shops';
import type { StaffIdentity } from '@dakly/contracts/staff-auth';
import type { StoreClosureResponse } from '@dakly/contracts/stores';

import { StoreTransaction } from '../platform/database/store-transaction';
import { StoreClosureService } from '../stores/store-closure.service';
import { StaffAuditService } from './staff-audit.service';
import { SupportService } from './support.service';

type Staff = StaffIdentity & { sessionId: string };

// Undoes a closure inside its 30 days. The staff audit row is committed with the change (ADM-R3);
// the shop's own log gets its entry from the closure service.
@Injectable()
export class StoreReopenService {
  constructor(
    @Inject(SupportService) private readonly support: SupportService,
    @Inject(StaffAuditService) private readonly audit: StaffAuditService,
    @Inject(StoreClosureService) private readonly closure: StoreClosureService,
    @Inject(StoreTransaction) private readonly transaction: StoreTransaction,
  ) {}

  reopen(
    staff: Staff,
    storeId: string,
    input: ReopenStoreInput,
    ip: string,
  ): Promise<StoreClosureResponse> {
    return this.transaction.runLocked(storeId, async () => {
      await this.support.authorizeStoreRecovery(storeId, staff);
      await this.audit.recordForStore(storeId, {
        actor: { kind: 'staff', staffUserId: staff.id },
        action: 'store.reopened',
        targetType: 'store',
        targetId: storeId,
        reason: input.reason,
        ip,
      });
      return this.closure.reopen(storeId, staff.id, input.reason);
    });
  }
}
