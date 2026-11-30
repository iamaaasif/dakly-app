'use client';

import { Plus, Search } from 'lucide-react';
import Link from 'next/link';
import { useId, useState } from 'react';
import { useFormContext, useWatch } from 'react-hook-form';

import { formatCount } from '@dakly/contracts/money';
import type { SegmentListItem } from '@dakly/contracts/segments';
import { Checkbox } from '@dakly/ui/checkbox';
import { cn } from '@dakly/ui/cn';
import { Input } from '@dakly/ui/input';

import { useCampaignSegments } from '../api/campaign-segments';
import { summarizeSegmentRules } from '../segment-summary';
import { type AudienceForm, maxSegments } from './audience-form';
import { useDebouncedValue } from '@/lib/use-debounced-value';

export function AudienceSegmentPicker({
  savedIds,
  recommended,
}: {
  savedIds: string[];
  recommended?: { id: string; reason: string };
}) {
  const { control, setValue } = useFormContext<AudienceForm>();
  const chosen = useWatch({ control, name: 'includeSegmentIds' });
  const leftOut = useWatch({ control, name: 'excludeSegmentIds' });
  const titleId = useId();
  const [search, setSearch] = useState('');
  const segments = useCampaignSegments(savedIds, useDebouncedValue(search.trim(), 300));
  const toggle = (id: string, checked: boolean) =>
    setValue('includeSegmentIds', checked ? [...chosen, id] : chosen.filter((v) => v !== id), {
      shouldDirty: true,
    });
  return (
    <div
      role="group"
      aria-labelledby={titleId}
      className="space-y-3 rounded-lg border border-border p-4"
    >
      <PickerHeader titleId={titleId} selected={chosen.length} />
      <SegmentSearch value={search} onChange={setSearch} />
      {segments.data?.items.length === 0 && (
        <p className="text-sm text-text-muted">No segment has that name.</p>
      )}
      <ul className="space-y-2">
        {segments.data?.items.map((segment) => {
          const checked = chosen.includes(segment.id);
          return (
            <SegmentRow
              key={segment.id}
              segment={segment}
              reason={recommended?.id === segment.id ? recommended.reason : undefined}
              checked={checked}
              disabled={leftOut.includes(segment.id) || (!checked && chosen.length >= maxSegments)}
              onToggle={(value) => toggle(segment.id, value)}
            />
          );
        })}
      </ul>
      <Link
        href="/segments"
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex min-h-10 items-center gap-1 font-medium text-action"
      >
        <Plus aria-hidden="true" size={16} strokeWidth={1.75} />
        Build a custom segment
      </Link>
    </div>
  );
}

function SegmentRow({
  segment,
  reason,
  checked,
  disabled,
  onToggle,
}: {
  segment: SegmentListItem;
  reason?: string;
  checked: boolean;
  disabled: boolean;
  onToggle: (checked: boolean) => void;
}) {
  return (
    <li>
      <label
        className={cn(
          'flex min-h-14 items-center gap-3 rounded-md border px-3 py-2',
          checked ? 'border-primary bg-primary-soft' : 'border-border',
          disabled && 'text-text-subtle',
        )}
      >
        <Checkbox
          checked={checked}
          disabled={disabled}
          onCheckedChange={(value) => onToggle(value === true)}
        />
        <span className="min-w-0 flex-1">
          <span className="block font-medium">
            {segment.name}
            {reason && (
              <span
                title={reason}
                className="ml-2 rounded-sm bg-primary-soft px-1.5 py-px text-xs font-medium text-action"
              >
                Recommended
                <span className="sr-only"> for your goal: {reason}</span>
              </span>
            )}
          </span>
          <span className="block truncate text-sm text-text-muted">
            {summarizeSegmentRules(segment.rules)}
          </span>
        </span>
        <span className="font-semibold tabular-nums">{formatCount(segment.contactCount)}</span>
      </label>
    </li>
  );
}

function SegmentSearch({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <div className="relative">
      <Search
        aria-hidden="true"
        size={16}
        strokeWidth={1.75}
        className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-text-muted"
      />
      <Input
        type="search"
        aria-label="Search segments"
        placeholder="Search segments"
        className="pl-9"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  );
}

function PickerHeader({ titleId, selected }: { titleId: string; selected: number }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div>
        <h3 id={titleId} className="font-semibold">
          Send to
        </h3>
        <p className="text-sm text-text-muted">Pick one or more, or build your own.</p>
      </div>
      <span className="rounded-full bg-neutral-soft px-3 py-1 text-sm font-medium text-text-secondary">
        {selected} {selected === 1 ? 'segment' : 'segments'} selected
      </span>
    </div>
  );
}
