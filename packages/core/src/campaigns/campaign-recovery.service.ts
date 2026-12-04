import { Inject, Injectable } from '@nestjs/common';

import { Clock } from '../platform/clock';
import { CampaignSendingRepository } from './campaign-sending.repository';
import { CampaignsRepository } from './campaigns.repository';
import { CampaignsService } from './campaigns.service';

@Injectable()
export class CampaignRecoveryService {
  constructor(
    @Inject(CampaignSendingRepository) private readonly sending: CampaignSendingRepository,
    @Inject(CampaignsRepository) private readonly repository: CampaignsRepository,
    @Inject(CampaignsService) private readonly campaigns: CampaignsService,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  async cancelBeforeRecovery(storeId: string): Promise<void> {
    const pending = await this.sending.lockCampaignsForRecovery(storeId);
    for (const { id, status } of pending) {
      await this.sending.retireUnsubmittedForRecovery(storeId, id);
      if (status === 'cancelled') continue;
      if (status !== 'approving') {
        await this.campaigns.cancel(storeId, id, { kind: 'system' });
        continue;
      }
      // An unfinished approval has provisional recipients. It has not reserved any credits.
      const now = this.clock.now();
      await this.repository.cancelQueuedRecipients(storeId, id);
      await this.repository.changeStatus(
        storeId,
        id,
        { status },
        {
          status: 'cancelled',
          finishedAt: now,
          updatedAt: now,
        },
      );
    }
  }
}
