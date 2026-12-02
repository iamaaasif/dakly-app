'use client';

import { useState } from 'react';
import { useFormContext, useWatch } from 'react-hook-form';

import type { CampaignChannel, CampaignGoal } from '@dakly/contracts/campaigns';
import { Skeleton } from '@dakly/ui/skeleton';

import { useCampaignSegments } from '../api/campaign-segments';
import { campaignChannelLabels } from '../campaign-labels';
import { recommendSegment } from '../segment-recommendation';
import { AudienceBreakdown } from './audience-breakdown';
import type { AudienceForm } from './audience-form';
import { AudienceLeaveOut } from './audience-leave-out';
import { AudienceModeCards } from './audience-mode-cards';
import { AudienceSegmentPicker } from './audience-segment-picker';

const audienceFieldNames = [
  'audienceAll',
  'includeSegmentIds',
  'excludeSegmentIds',
  'skipRecentBuyerDays',
] as const;

export function CampaignAudienceFields({
  campaignId,
  channel,
}: {
  campaignId: string;
  channel: CampaignChannel;
}) {
  const { getValues, control } = useFormContext<AudienceForm & { goal: CampaignGoal | null }>();
  // The draft's own picks, as saved: ticking boxes later must not refetch the list.
  const [savedIds] = useState(() => getValues('includeSegmentIds'));
  const segments = useCampaignSegments(savedIds);
  const pick = useWatch({ control, name: audienceFieldNames });
  const goal = useWatch({ control, name: 'goal' });
  if (segments.isPending) return <Skeleton className="h-40 w-full" />;
  if (segments.isError) return <p role="alert">Your segments could not load. Try again soon.</p>;
  const items = segments.data.items;
  const [audienceAll, includeSegmentIds, excludeSegmentIds, skipRecentBuyerDays] = pick;
  return (
    <div className="space-y-4">
      <header className="space-y-1">
        <h2 className="text-lg font-semibold">Who should receive it?</h2>
        <p className="text-sm text-text-muted">
          Pick who gets this message. People without {campaignChannelLabels[channel]} consent are
          removed automatically.
        </p>
      </header>
      <AudienceModeCards channel={channel} />
      {!audienceAll && (
        <AudienceSegmentPicker savedIds={savedIds} recommended={recommendSegment(goal, items)} />
      )}
      {items.length > 0 && <AudienceLeaveOut items={items} />}
      <AudienceBreakdown
        campaignId={campaignId}
        channel={channel}
        pick={{ audienceAll, includeSegmentIds, excludeSegmentIds, skipRecentBuyerDays }}
        names={new Map(items.map(({ id, name }) => [id, name]))}
      />
    </div>
  );
}
