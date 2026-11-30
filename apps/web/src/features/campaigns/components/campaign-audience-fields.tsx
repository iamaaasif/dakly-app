'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useFormContext, useWatch } from 'react-hook-form';

import type { CampaignChannel } from '@dakly/contracts/campaigns';
import { Skeleton } from '@dakly/ui/skeleton';

import { useCampaignSegments } from '../api/campaign-segments';
import { campaignChannelLabels } from '../campaign-labels';
import { AudienceBreakdown } from './audience-breakdown';
import type { AudienceForm } from './audience-form';
import { AudienceLeaveOut } from './audience-leave-out';
import { AudienceSegmentPicker } from './audience-segment-picker';

export function CampaignAudienceFields({
  campaignId,
  channel,
}: {
  campaignId: string;
  channel: CampaignChannel;
}) {
  const { getValues, control } = useFormContext<AudienceForm>();
  // The draft's own picks, as saved: ticking boxes later must not refetch the list.
  const [savedIds] = useState(() => getValues('includeSegmentIds'));
  const segments = useCampaignSegments(savedIds);
  const include = useWatch({ control, name: 'includeSegmentIds' });
  const exclude = useWatch({ control, name: 'excludeSegmentIds' });
  if (segments.isPending) return <Skeleton className="h-40 w-full" />;
  if (segments.isError) return <p role="alert">Your segments could not load. Try again soon.</p>;
  const items = segments.data.items;
  return (
    <div className="space-y-4">
      <header className="space-y-1">
        <h2 className="text-lg font-semibold">Who should receive it?</h2>
        <p className="text-sm text-text-muted">
          Pick the segments that get this message. People without {campaignChannelLabels[channel]}{' '}
          consent are removed automatically.
        </p>
      </header>
      {items.length ? (
        <>
          <AudienceSegmentPicker savedIds={savedIds} />
          <AudienceLeaveOut items={items} />
        </>
      ) : (
        <p className="text-text-muted">
          You have no segments yet.{' '}
          <Link href="/segments" className="font-medium text-action underline">
            Create a segment
          </Link>{' '}
          to choose who gets this campaign.
        </p>
      )}
      <AudienceBreakdown
        campaignId={campaignId}
        channel={channel}
        includeIds={include}
        excludeIds={exclude}
        names={new Map(items.map(({ id, name }) => [id, name]))}
      />
    </div>
  );
}
