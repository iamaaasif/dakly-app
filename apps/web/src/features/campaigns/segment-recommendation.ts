import type { CampaignGoal } from '@dakly/contracts/campaigns';
import type { SegmentCondition, SegmentListItem } from '@dakly/contracts/segments';

type Fit = { reason: string; fits: (condition: SegmentCondition) => boolean };

// Segment rules hold order counts and spend, not dates, so the goal can only say what kind of
// buyer fits it. The rule is fixed and the reason is shown, so the owner can see why.
const pastBuyers: Fit = {
  reason: 'People who have ordered before',
  fits: (c) => c.field === 'order_count' && c.operator === 'at_least' && c.count >= 1,
};
const bigSpenders: Fit = {
  reason: 'Your biggest spenders and most frequent buyers',
  fits: (c) =>
    (c.field === 'total_spent' && c.operator === 'at_least') ||
    (c.field === 'order_count' && c.operator === 'at_least' && c.count >= 3),
};
const newcomers: Fit = {
  reason: 'People with at most one order',
  fits: (c) => c.field === 'order_count' && c.operator === 'at_most' && c.count <= 1,
};

const fitsByGoal: Partial<Record<CampaignGoal, Fit>> = {
  win_back: pastBuyers,
  repeat_purchase: pastBuyers,
  new_collection: pastBuyers,
  discount: pastBuyers,
  clearance: pastBuyers,
  best_sellers: pastBuyers,
  seasonal: pastBuyers,
  vip_offer: bigSpenders,
  welcome: newcomers,
};

// The largest segment that fits the goal, or nothing when none does.
export function recommendSegment(
  goal: CampaignGoal | null,
  segments: SegmentListItem[],
): { id: string; reason: string } | undefined {
  const fit = goal ? fitsByGoal[goal] : undefined;
  if (!fit) return undefined;
  const best = segments
    .filter(
      (segment) =>
        segment.contactCount > 0 &&
        segment.rules.conditions.some((item) => !('match' in item) && fit.fits(item)),
    )
    .sort((a, b) => b.contactCount - a.contactCount)[0];
  return best && { id: best.id, reason: fit.reason };
}
