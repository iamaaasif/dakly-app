'use client';

import { ChevronDown, Plus, X } from 'lucide-react';
import { useId } from 'react';
import { useFormContext, useWatch } from 'react-hook-form';

import { Button } from '@dakly/ui/button';
import { Checkbox } from '@dakly/ui/checkbox';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '@dakly/ui/dropdown-menu';

import { type AudienceForm, maxSegments, recentBuyerDays } from './audience-form';

export function AudienceLeaveOut({ items }: { items: { id: string; name: string }[] }) {
  const titleId = useId();
  const { control, setValue } = useFormContext<AudienceForm>();
  const left = useWatch({ control, name: 'excludeSegmentIds' });
  const sendTo = useWatch({ control, name: 'includeSegmentIds' });
  const change = (next: string[]) => setValue('excludeSegmentIds', next, { shouldDirty: true });
  const toggle = (id: string, checked: boolean) =>
    change(checked ? [...left, id] : left.filter((value) => value !== id));
  return (
    <div
      role="group"
      aria-labelledby={titleId}
      className="space-y-3 rounded-lg border border-border p-4"
    >
      <h3 id={titleId} className="font-semibold">
        Leave out <span className="font-normal text-text-muted">· optional</span>
      </h3>
      <p className="text-sm text-text-muted">
        Leave people out, even if they are in a segment above.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="secondary">
              <Plus aria-hidden="true" size={16} strokeWidth={1.75} />
              Leave out a segment
              <ChevronDown aria-hidden="true" size={16} strokeWidth={1.75} />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="max-h-72 overflow-y-auto">
            {items.map(({ id, name }) => (
              <DropdownMenuCheckboxItem
                key={id}
                checked={left.includes(id)}
                disabled={sendTo.includes(id) || (!left.includes(id) && left.length >= maxSegments)}
                onCheckedChange={(checked) => toggle(id, checked === true)}
              >
                {name}
              </DropdownMenuCheckboxItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        {left.map((id) => (
          <button
            key={id}
            type="button"
            onClick={() => toggle(id, false)}
            className="inline-flex min-h-10 items-center gap-1 rounded-full bg-neutral-soft px-3 text-sm font-medium"
          >
            {items.find((item) => item.id === id)?.name ?? 'Segment'}
            <span className="sr-only">Stop leaving out</span>
            <X aria-hidden="true" size={14} strokeWidth={1.75} />
          </button>
        ))}
      </div>
      <SkipRecentBuyers />
    </div>
  );
}

function SkipRecentBuyers() {
  const { control, setValue } = useFormContext<AudienceForm>();
  const days = useWatch({ control, name: 'skipRecentBuyerDays' });
  return (
    <label className="flex min-h-10 items-start gap-3 pt-1">
      <Checkbox
        checked={days !== null}
        onCheckedChange={(checked) =>
          setValue('skipRecentBuyerDays', checked === true ? recentBuyerDays : null, {
            shouldDirty: true,
          })
        }
        className="mt-1"
      />
      <span>
        <span className="block">Skip customers who ordered in the last {recentBuyerDays} days</span>
        <span className="block text-sm text-text-muted">
          They just bought, so an offer can feel pushy.
        </span>
      </span>
    </label>
  );
}
