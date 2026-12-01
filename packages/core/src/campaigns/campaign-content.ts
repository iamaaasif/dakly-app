import {
  messengerCampaignContentSchema,
  smsCampaignContentSchema,
  whatsappCampaignContentSchema,
  type CampaignChannel,
  type CampaignContent,
  type ChangeCampaignInput,
} from '@dakly/contracts/campaigns';

// SMS and Messenger campaigns carry text; a WhatsApp campaign carries a template, so it has none.
export function campaignText(content: CampaignContent): string {
  return 'text' in content ? content.text : '';
}

const CONTENT_SCHEMAS = {
  sms: smsCampaignContentSchema,
  messenger: messengerCampaignContentSchema,
  whatsapp: whatsappCampaignContentSchema,
} as const;

// The channel is not part of a change, so a change is checked against the campaign's channel.
export function changeFitsChannel(
  channel: CampaignChannel,
  { content, channelConnectionId, whatsappTemplateId }: ChangeCampaignInput,
): boolean {
  if (content !== undefined && !CONTENT_SCHEMAS[channel].safeParse(content).success) return false;
  if (channelConnectionId !== undefined && channel !== 'messenger') return false;
  return whatsappTemplateId === undefined || channel === 'whatsapp';
}
