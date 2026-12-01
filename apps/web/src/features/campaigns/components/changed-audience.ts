import type { CampaignResponse } from '@dakly/contracts/campaigns';

export type AudienceValues = Pick<
  CampaignResponse,
  'audienceAll' | 'includeSegmentIds' | 'excludeSegmentIds' | 'skipRecentBuyerDays'
>;

export const noAudience: AudienceValues = {
  audienceAll: false,
  includeSegmentIds: [],
  excludeSegmentIds: [],
  skipRecentBuyerDays: null,
};

export function audienceValuesOf(campaign: CampaignResponse): AudienceValues {
  return {
    audienceAll: campaign.audienceAll,
    includeSegmentIds: campaign.includeSegmentIds,
    excludeSegmentIds: campaign.excludeSegmentIds,
    skipRecentBuyerDays: campaign.skipRecentBuyerDays,
  };
}

// Only the audience fields that differ from the saved draft go into the change, so an untouched
// audience is never sent again.
export function changedAudience(campaign: CampaignResponse, input: AudienceValues) {
  const saved = audienceValuesOf(campaign);
  const sameIds = (before: string[], after: string[]) =>
    before.length === after.length && before.every((id) => after.includes(id));
  return {
    ...(saved.audienceAll !== input.audienceAll && { audienceAll: input.audienceAll }),
    ...(!sameIds(saved.includeSegmentIds, input.includeSegmentIds) && {
      includeSegmentIds: input.includeSegmentIds,
    }),
    ...(!sameIds(saved.excludeSegmentIds, input.excludeSegmentIds) && {
      excludeSegmentIds: input.excludeSegmentIds,
    }),
    ...(saved.skipRecentBuyerDays !== input.skipRecentBuyerDays && {
      skipRecentBuyerDays: input.skipRecentBuyerDays,
    }),
  };
}
