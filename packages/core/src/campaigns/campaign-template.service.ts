import { Inject, Injectable } from '@nestjs/common';

import type { CampaignPauseReason } from '@dakly/contracts/campaigns';
import { campaignSendableTemplate } from '@dakly/contracts/whatsapp-templates';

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

  async pauseReason(storeId: string, templateId: string) {
    return templatePauseReason(await this.templates.forCampaign(storeId, templateId));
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
    assertFilledIn(template, campaign.content);
    return template;
  }
}

// Meta's own verdicts last until the template changes, so they pause the campaign; a template
// that is only back in review is worth waiting for.
export function templatePauseReason(template: {
  status: string;
  category: string;
  qualityRating: string;
}): Extract<CampaignPauseReason, 'template_rejected' | 'whatsapp_quality'> | undefined {
  if (['rejected', 'paused', 'disabled'].includes(template.status)) return 'template_rejected';
  if (template.status !== 'approved') return undefined;
  if (template.category !== 'marketing') return 'template_rejected';
  return template.qualityRating === 'red' ? 'whatsapp_quality' : undefined;
}

export function headerImageOf(content: Campaign['content']): string | undefined {
  return 'variables' in content ? content.imageUrl : undefined;
}

type SendableTemplate = Parameters<typeof campaignSendableTemplate>[0] & {
  variableCount: number | 'invalid';
};

// A picture header takes the image the owner linked. Other headers, and a value in a header or
// link, are not filled by the send, so Meta would refuse them.
function assertFilledIn(template: SendableTemplate, content: Campaign['content']) {
  if (!campaignSendableTemplate(template))
    throw campaignError('CAMPAIGN_TEMPLATE_HEADER_UNSUPPORTED');
  if (template.headerFormat === 'image' && !headerImageOf(content))
    throw campaignError('CAMPAIGN_TEMPLATE_IMAGE_REQUIRED');
  if (template.variableCount === 'invalid') throw campaignError('CAMPAIGN_TEMPLATE_NOT_SENDABLE');
  const variables = 'variables' in content ? content.variables : [];
  if (variables.length !== template.variableCount)
    throw campaignError('CAMPAIGN_TEMPLATE_VARIABLES');
}
