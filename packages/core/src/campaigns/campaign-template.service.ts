import { Inject, Injectable } from '@nestjs/common';

import { bodyOnlyTemplate } from '@dakly/contracts/whatsapp-templates';

import { WhatsAppTemplatesService } from '../whatsapp-templates/whatsapp-templates.service';
import { campaignError } from './campaigns.errors';
import type { Campaign } from './campaigns.repository';

// What a WhatsApp campaign needs from the template it sends.
@Injectable()
export class CampaignTemplateService {
  constructor(
    @Inject(WhatsAppTemplatesService) private readonly templates: WhatsAppTemplatesService,
  ) {}

  listSendable(storeId: string) {
    return this.templates.listForCampaigns(storeId);
  }

  // A draft may name any template of the shop that sits on its number; Meta's verdict is only
  // needed at approval, because a template can still be in review while the owner writes.
  async assertOnConnection(storeId: string, templateId: string, connectionId: string) {
    const template = await this.templates.forCampaign(storeId, templateId);
    if (template.connectionId !== connectionId)
      throw campaignError('CAMPAIGN_TEMPLATE_NOT_SENDABLE');
    return template;
  }

  async assertSendable(
    storeId: string,
    campaign: Pick<Campaign, 'whatsappTemplateId' | 'channelConnectionId' | 'content'>,
  ) {
    if (!campaign.whatsappTemplateId || !campaign.channelConnectionId)
      throw campaignError('CAMPAIGN_TEMPLATE_REQUIRED');
    const template = await this.assertOnConnection(
      storeId,
      campaign.whatsappTemplateId,
      campaign.channelConnectionId,
    );
    if (
      template.status !== 'approved' ||
      template.category !== 'marketing' ||
      template.qualityRating === 'red'
    )
      throw campaignError('CAMPAIGN_TEMPLATE_NOT_SENDABLE');
    // The send fills body variables only; a header or link that needs a value of its own would fail at Meta.
    if (!bodyOnlyTemplate(template)) throw campaignError('CAMPAIGN_TEMPLATE_HEADER_UNSUPPORTED');
    if (template.variableCount === 'invalid') throw campaignError('CAMPAIGN_TEMPLATE_NOT_SENDABLE');
    const variables = 'variables' in campaign.content ? campaign.content.variables : [];
    if (variables.length !== template.variableCount)
      throw campaignError('CAMPAIGN_TEMPLATE_VARIABLES');
    return template;
  }
}
