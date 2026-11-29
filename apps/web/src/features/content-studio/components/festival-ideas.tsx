import { CalendarDays, ChevronRight } from 'lucide-react';

import { upcomingFestivals } from '@dakly/contracts/festival-calendar';

import type { GenerateForm } from './generate-form-types';
import { dhakaDayKey, formatShortDate } from '@/lib/format-date';
import { pluralize } from '@/lib/pluralize';

const withinDays = 45;
const shown = 3;

const shortDate = (date: string) => formatShortDate(`${date}T00:00:00+06:00`);

function when(daysAway: number) {
  if (daysAway === 0) return 'today';
  return daysAway === 1 ? 'tomorrow' : `in ${pluralize(daysAway, 'day')}`;
}

// Festival dates are a guide, so the panel says so and the owner checks the day before posting.
export function FestivalIdeas({ form }: { form: GenerateForm }) {
  const festivals = upcomingFestivals(dhakaDayKey(new Date()), withinDays, shown);
  if (!festivals.length) return null;
  return (
    <div className="space-y-2 text-left">
      <p className="text-center text-xs font-semibold tracking-wide text-text-muted uppercase">
        Coming up
      </p>
      {festivals.map(({ name, date, purpose, daysAway }) => (
        <button
          key={name}
          type="button"
          onClick={() => {
            form.setValue('kind', 'facebook_post');
            form.setValue('idea', purpose === 'sale' ? 'Sale or offer' : 'Festival greeting');
            form.setValue('notes', `${name}, ${shortDate(date)}`);
          }}
          className="flex min-h-10 w-full items-center justify-between gap-3 rounded-md border border-border px-3 text-sm font-medium hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        >
          <span className="flex items-center gap-3">
            <span
              aria-hidden="true"
              className="rounded grid size-6 place-items-center bg-primary-soft text-action"
            >
              <CalendarDays size={14} strokeWidth={1.75} />
            </span>
            <span>
              {name}
              <span className="font-normal text-text-muted">
                {' '}
                · {shortDate(date)} · {when(daysAway)}
              </span>
            </span>
          </span>
          <ChevronRight aria-hidden="true" size={16} className="text-text-muted" />
        </button>
      ))}
      <p className="text-center text-xs text-text-muted">
        Dates are a guide. Eid and Ramadan follow the moon, so check the day before you post.
      </p>
    </div>
  );
}
