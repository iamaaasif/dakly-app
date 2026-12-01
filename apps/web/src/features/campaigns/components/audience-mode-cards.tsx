'use client';

import { Layers, Users } from 'lucide-react';
import { type ReactNode, useId } from 'react';
import { useFormContext, useWatch } from 'react-hook-form';

import type { CampaignChannel } from '@dakly/contracts/campaigns';
import { formatCount } from '@dakly/contracts/money';
import { cn } from '@dakly/ui/cn';

import { useChannelReach } from '../api/campaign-channel-reach';
import { campaignChannelLabels } from '../campaign-labels';
import type { AudienceForm } from './audience-form';

const reachKeys = { sms: 'sms', messenger: 'messenger', whatsapp: 'whatsapp' } as const;

export function AudienceModeCards({ channel }: { channel: CampaignChannel }) {
  const { control, setValue } = useFormContext<AudienceForm>();
  const all = useWatch({ control, name: 'audienceAll' });
  const chosen = useWatch({ control, name: 'includeSegmentIds' });
  const reach = useChannelReach();
  const choose = (audienceAll: boolean) => {
    setValue('audienceAll', audienceAll, { shouldDirty: true });
    if (audienceAll) setValue('includeSegmentIds', [], { shouldDirty: true });
  };
  return (
    <div role="radiogroup" aria-label="Who to send to" className="grid gap-3 sm:grid-cols-2">
      <ModeCard
        icon={<Users aria-hidden="true" size={20} strokeWidth={1.75} />}
        title="All customers"
        selected={all}
        onSelect={() => choose(true)}
        description={`Everyone you can reach on ${campaignChannelLabels[channel]}.`}
        detail={reach.data ? `${formatCount(reach.data[reachKeys[channel]])} customers` : undefined}
      />
      <ModeCard
        icon={<Layers aria-hidden="true" size={20} strokeWidth={1.75} />}
        title="Manual selection"
        selected={!all}
        onSelect={() => choose(false)}
        description="Choose one or more segments."
        detail={`${chosen.length} ${chosen.length === 1 ? 'segment' : 'segments'} selected`}
      />
    </div>
  );
}

function ModeCard({
  icon,
  title,
  description,
  detail,
  selected,
  onSelect,
}: {
  icon: ReactNode;
  title: string;
  description: string;
  detail?: string;
  selected: boolean;
  onSelect: () => void;
}) {
  const id = useId();
  return (
    <label
      htmlFor={id}
      className={cn(
        'flex min-h-24 cursor-pointer items-start gap-3 rounded-lg border p-4 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-focus',
        selected ? 'border-primary bg-primary-soft' : 'border-border',
      )}
    >
      <span className="rounded-md bg-neutral-soft p-2">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block font-semibold">{title}</span>
        <span className="block text-sm text-text-muted">{description}</span>
        {detail && <span className="mt-1 block text-sm font-semibold">{detail}</span>}
      </span>
      <input
        id={id}
        type="radio"
        name="audience-mode"
        checked={selected}
        onChange={onSelect}
        className="mt-1 size-4 accent-primary"
      />
    </label>
  );
}
