'use client';

import {
  type CampaignChannel,
  type CampaignEstimateResponse,
  recipientSkipReasons,
} from '@dakly/contracts/campaigns';
import { formatCount } from '@dakly/contracts/money';
import { Skeleton } from '@dakly/ui/skeleton';

import { useAudienceBreakdown } from '../api/campaign-estimate';
import { campaignChannelLabels } from '../campaign-labels';
import { useDebouncedValue } from '@/lib/use-debounced-value';

type Reason = (typeof recipientSkipReasons)[number];

// The send checks name each reason; these are the words the owner reads next to the count.
function reasonLabel(reason: Reason, channel: CampaignChannel): string {
  const channelName = campaignChannelLabels[channel];
  const labels: Record<Reason, string> = {
    no_consent: `No ${channelName} consent`,
    not_customer: 'Not a customer',
    blocked: 'Blocked messages',
    no_address:
      channel === 'sms' ? 'Invalid or missing number' : `Never wrote to this ${channelName} Page`,
    over_plan_limit: 'Over your plan limit',
    frequency_cap: 'Got a message recently',
    window_closed: 'Last wrote more than 23 hours ago',
    meta_user_limit: 'Reached the Meta limit for one person',
    do_not_call: 'Asked not to be contacted',
    daily_reach_limit: 'Over the daily reach limit',
    no_credits: 'Over your credits',
  };
  return labels[reason];
}

export function AudienceBreakdown({
  campaignId,
  channel,
  includeIds,
  excludeIds,
  names,
}: {
  campaignId: string;
  channel: CampaignChannel;
  includeIds: string[];
  excludeIds: string[];
  names: Map<string, string>;
}) {
  // Ticking several boxes in a row asks once, after the last tick.
  const includeKey = useDebouncedValue(includeIds.join(','), 400);
  const excludeKey = useDebouncedValue(excludeIds.join(','), 400);
  const pick = {
    includeSegmentIds: includeKey ? includeKey.split(',') : [],
    excludeSegmentIds: excludeKey ? excludeKey.split(',') : [],
  };
  const { data, isPending, isError } = useAudienceBreakdown(campaignId, pick);
  return (
    <section
      aria-label="Who gets this campaign"
      className="space-y-3 rounded-lg border border-border bg-primary-soft p-4"
    >
      <h3 className="text-xs font-semibold tracking-wide text-text-muted uppercase">
        Who gets this campaign
      </h3>
      {includeIds.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {includeIds.map((id) => (
            <li key={id} className="rounded-full bg-surface px-3 py-1 text-sm font-medium">
              {names.get(id) ?? 'Segment'}
            </li>
          ))}
        </ul>
      )}
      <BreakdownBody
        hasPick={includeIds.length > 0}
        channel={channel}
        estimate={{ data, isPending, isError }}
      />
    </section>
  );
}

function Row({ label, value, muted }: { label: string; value: string; muted?: boolean }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className={muted ? 'text-text-muted' : 'font-medium'}>{label}</dt>
      <dd className={muted ? 'text-text-muted tabular-nums' : 'font-medium tabular-nums'}>
        {value}
      </dd>
    </div>
  );
}

function BreakdownBody({
  hasPick,
  channel,
  estimate: { data, isPending, isError },
}: {
  hasPick: boolean;
  channel: CampaignChannel;
  estimate: { data?: CampaignEstimateResponse; isPending: boolean; isError: boolean };
}) {
  if (!hasPick)
    return <p className="text-text-muted">Choose a segment to see who gets this message.</p>;
  if (isError) return <p role="alert">The count could not load. Try again soon.</p>;
  if (isPending || !data) return <Skeleton className="h-28 w-full" />;
  return (
    <>
      <p>
        <span className="text-3xl font-semibold tabular-nums">
          {formatCount(data.recipientsCount)}
          {!data.isComplete && '+'}
        </span>{' '}
        {data.recipientsCount === 1 ? 'customer' : 'customers'} will get it on{' '}
        {campaignChannelLabels[channel]}
      </p>
      <dl className="space-y-2 border-t border-border pt-3">
        <Row label="In these segments" value={formatCount(data.audienceCount)} />
        {recipientSkipReasons
          .filter((reason) => data.skippedByReason[reason])
          .map((reason) => (
            <Row
              key={reason}
              label={reasonLabel(reason, channel)}
              value={`\u2212${formatCount(data.skippedByReason[reason] ?? 0)}`}
              muted
            />
          ))}
      </dl>
      {!data.isComplete && (
        <p className="text-sm text-text-muted">
          This is a floor: Dakly counted the first people in a large audience. Approval checks
          everyone.
        </p>
      )}
    </>
  );
}
