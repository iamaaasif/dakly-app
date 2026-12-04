import { Inject, Injectable } from '@nestjs/common';

import type { ReopenStoreInput } from '@dakly/contracts/admin-shops';
import type { StaffIdentity } from '@dakly/contracts/staff-auth';
import type { StoreClosureResponse } from '@dakly/contracts/stores';

import { CampaignRecoveryService } from '../campaigns/campaign-recovery.service';
import { QueuedMessageRecoveryService } from '../messaging/queued-message-recovery.service';
import { StoreTransaction } from '../platform/database/store-transaction';
import { SocialRecoveryService } from '../social/social-recovery.service';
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
    @Inject(CampaignRecoveryService) private readonly campaigns: CampaignRecoveryService,
    @Inject(QueuedMessageRecoveryService) private readonly messages: QueuedMessageRecoveryService,
    @Inject(SocialRecoveryService) private readonly social: SocialRecoveryService,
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
      const reopened = await this.closure.reopen(storeId, staff.id, input.reason);
      // The outer transaction keeps the active status hidden until queued work is retired.
      await this.campaigns.cancelBeforeRecovery(storeId);
      await this.messages.cancelBeforeRecovery(storeId);
      await this.social.cancelBeforeRecovery(storeId);
      return reopened;
    });
  }
}
