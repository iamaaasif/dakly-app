import type { CampaignResponse } from '@dakly/contracts/campaigns';
import { formatCount, formatMoney } from '@dakly/contracts/money';

import { formatPercent } from '@/lib/format-percent';

const notStarted: CampaignResponse['status'][] = ['draft', 'waiting_approval', 'approving'];

// Each value is null where the campaign has nothing to show yet; the table draws a dash there.
export type CampaignMetrics = {
  sent: string | null;
  clickRate: string | null;
  openRate: string | null;
  orders: string | null;
  revenue: string | null;
};

export function campaignMetrics({
  status,
  channel,
  counts,
  attribution,
}: Pick<CampaignResponse, 'status' | 'channel' | 'counts' | 'attribution'>): CampaignMetrics {
  if (notStarted.includes(status))
    return { sent: null, clickRate: null, openRate: null, orders: null, revenue: null };
  const { sent, tapped, read, recipients } = counts;
  return {
    sent: sent === 0 && recipients > 0 ? `${formatCount(recipients)} planned` : formatCount(sent),
    clickRate: sent > 0 ? formatPercent(tapped / sent) : null,
    // SMS gives no read receipts, so an open rate would read as zero opens.
    openRate: sent > 0 && channel !== 'sms' ? formatPercent(read / sent) : null,
    orders: attribution ? formatCount(BigInt(attribution.orders)) : null,
    revenue: attribution ? formatMoney(BigInt(attribution.revenuePoisha)) : null,
  };
}

// A campaign that went out shows when it started; the others show when they are set to go.
export function campaignDate({
  startedAt,
  scheduledFor,
  createdAt,
}: Pick<CampaignResponse, 'startedAt' | 'scheduledFor' | 'createdAt'>): string {
  return startedAt ?? scheduledFor ?? createdAt;
}

export function campaignAudience({
  source,
  includeSegmentIds,
}: Pick<CampaignResponse, 'source' | 'includeSegmentIds'>): string {
  if (source) return 'Follow-up audience';
  const count = includeSegmentIds.length;
  if (count === 0) return 'No audience yet';
  return count === 1 ? '1 segment' : `${count} segments`;
}
