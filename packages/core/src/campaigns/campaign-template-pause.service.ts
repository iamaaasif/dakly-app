import { Inject, Injectable } from '@nestjs/common';

import type { CampaignPauseReason } from '@dakly/contracts/campaigns';

import { NotificationsService } from '../notifications/notifications.service';
import { Clock } from '../platform/clock';
import { StoreTransaction } from '../platform/database/store-transaction';
import { CampaignCountsService } from './campaign-counts.service';
import { CampaignsRepository } from './campaigns.repository';

export type TemplatePauseReason = Extract<
  CampaignPauseReason,
  'template_rejected' | 'whatsapp_quality'
>;

const OWNER_TEXT: Record<TemplatePauseReason, string> = {
  template_rejected:
    'Meta rejected, paused or disabled the WhatsApp template. Fix or replace the template; the campaign sends again when Meta approves it.',
  whatsapp_quality:
    'Meta rated the WhatsApp template low quality. The campaign sends again when Meta raises the rating.',
};

// A verdict from Meta does not pass by waiting a few minutes, so the campaign stops and the
// owner is told, instead of trying again every 15 minutes.
@Injectable()
export class CampaignTemplatePauseService {
  constructor(
    @Inject(CampaignsRepository) private readonly campaigns: CampaignsRepository,
    @Inject(CampaignCountsService) private readonly counts: CampaignCountsService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
    @Inject(StoreTransaction) private readonly transaction: StoreTransaction,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  async pause(storeId: string, campaignId: string, reason: TemplatePauseReason): Promise<void> {
    const paused = await this.transaction.run(storeId, async () => {
      const campaign = await this.campaigns.lockCampaign(storeId, campaignId, 'update');
      if (campaign?.status !== 'sending') return undefined;
      await this.campaigns.changeStatus(
        storeId,
        campaignId,
        { status: 'sending' },
        { status: 'paused', pauseReason: reason, updatedAt: this.clock.now() },
      );
      await this.notifications.notify(storeId, {
        type: 'campaign.paused_for_template',
        category: 'fix_now',
        dedupeKey: `campaign-template:${campaignId}:${reason}`,
        recipientPermission: 'campaigns.edit',
        title: `"${campaign.name}" paused: WhatsApp template`,
        body: OWNER_TEXT[reason],
        actionUrl: `/campaigns/${campaignId}`,
      });
      return campaign;
    });
    if (paused) await this.counts.refresh(storeId, campaignId, 'force');
  }
}
