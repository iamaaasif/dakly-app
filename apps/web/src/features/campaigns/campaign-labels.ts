import type {
  CampaignApprovalFailureCode,
  CampaignChannel,
  CampaignGoal,
  CampaignResponse,
  CampaignStatus,
} from '@dakly/contracts/campaigns';
import { formatCount } from '@dakly/contracts/money';
import type { BadgeProps } from '@dakly/ui/badge';

export const campaignChannelLabels: Record<CampaignChannel, string> = {
  sms: 'SMS',
  whatsapp: 'WhatsApp',
  messenger: 'Facebook Messenger',
};

// The pill in the list is narrower than the full channel name.
export const campaignChannelPillLabels: Record<CampaignChannel, string> = {
  sms: 'SMS',
  whatsapp: 'WhatsApp',
  messenger: 'Messenger',
};

export const campaignStatusLabels: Record<CampaignStatus, string> = {
  draft: 'Draft',
  waiting_approval: 'Waiting for approval',
  approving: 'Approving',
  scheduled: 'Scheduled',
  sending: 'Sending',
  paused: 'Paused',
  sent: 'Sent',
  cancelled: 'Cancelled',
  failed: 'Failed',
};

// A pause Meta caused says so on the badge, so the list tells it apart from one the owner made.
export function campaignStatusLabel({
  status,
  pauseReason,
}: Pick<CampaignResponse, 'status' | 'pauseReason'>): string {
  if (status !== 'paused') return campaignStatusLabels[status];
  if (pauseReason === 'template_rejected' || pauseReason === 'whatsapp_quality')
    return 'Paused: WhatsApp template';
  return campaignStatusLabels.paused;
}

export const campaignStatusColors: Record<CampaignStatus, BadgeProps['variant']> = {
  draft: 'neutral',
  waiting_approval: 'warning',
  approving: 'info',
  scheduled: 'warning',
  sending: 'info',
  paused: 'warning',
  sent: 'success',
  cancelled: 'neutral',
  failed: 'danger',
};

export const campaignGoalLabels: Record<CampaignGoal, string> = {
  win_back: 'Win back customers',
  repeat_purchase: 'Increase repeat purchases',
  new_collection: 'Promote a new collection',
  vip_offer: 'Offer for VIP customers',
  discount: 'Announce a discount',
  clearance: 'Clearance',
  best_sellers: 'Promote best sellers',
  welcome: 'Welcome new customers',
  seasonal: 'Seasonal campaign',
  from_scratch: 'Start from scratch',
};

// Why an approval came back as a draft, in the words both the Schedule step and the confirmation
// screen show.
export const approvalFailureText: Record<CampaignApprovalFailureCode, string> = {
  WALLET_BALANCE_TOO_LOW:
    'Your SMS balance was too low to cover this campaign. Buy credits, then approve it again.',
  CAMPAIGN_NO_RECIPIENTS:
    'No one in this audience can get this message. Change the audience, then approve it again.',
  CAMPAIGN_SEND_TIME_PASSED:
    'The send time passed while the audience was being checked. Pick a new time.',
  SEGMENT_NOT_FOUND:
    'A segment in this audience was deleted. Choose the audience again, then approve it.',
};

// Meta bills a WhatsApp template message to the shop's own account, so Dakly shows no price.
export function campaignCostLabel(channel: CampaignChannel, smsCredits: number): string {
  if (channel === 'sms') return `${formatCount(smsCredits)} SMS credits`;
  return channel === 'whatsapp' ? 'Billed by Meta' : 'Free';
}
