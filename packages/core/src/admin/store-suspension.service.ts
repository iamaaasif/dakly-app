import { Inject, Injectable } from '@nestjs/common';

import type {
  ChangeStoreSuspensionInput,
  StoreSuspensionResponse,
} from '@dakly/contracts/admin-shops';
import type { StaffIdentity } from '@dakly/contracts/staff-auth';

import { StoreTransaction } from '../platform/database/store-transaction';
import { StoresService } from '../stores/stores.service';
import { StaffAuditService } from './staff-audit.service';
import { supportError } from './support.errors';
import { SupportService } from './support.service';

@Injectable()
export class StoreSuspensionService {
  constructor(
    @Inject(SupportService) private readonly support: SupportService,
    @Inject(StaffAuditService) private readonly audit: StaffAuditService,
    @Inject(StoresService) private readonly stores: StoresService,
    @Inject(StoreTransaction) private readonly transaction: StoreTransaction,
  ) {}

  change({
    staff,
    storeId,
    status,
    input: { reason },
    ip,
  }: {
    staff: StaffIdentity & { sessionId: string };
    storeId: string;
    status: StoreSuspensionResponse['status'];
    input: ChangeStoreSuspensionInput;
    ip: string;
  }): Promise<StoreSuspensionResponse> {
    return this.transaction.runLocked(storeId, async () => {
      await this.support.authorizeStoreSuspension(storeId, staff);
      const current = await this.stores.status(storeId);
      if (current === 'closing' || current === status)
        throw supportError('STORE_SUSPENSION_CHANGE_NOT_ALLOWED');
      await this.audit.recordForStore(storeId, {
        actor: { kind: 'staff', staffUserId: staff.id },
        action: status === 'suspended' ? 'store.suspended' : 'store.unsuspended',
        targetType: 'store',
        targetId: storeId,
        reason,
        ip,
      });
      const suspendedReason = status === 'suspended' ? reason : null;
      await this.stores.setSuspension(storeId, status, suspendedReason);
      return { status, suspendedReason };
    });
  }
}
