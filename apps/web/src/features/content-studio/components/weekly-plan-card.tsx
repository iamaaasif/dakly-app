import { CalendarRange, RefreshCw, Sparkles } from 'lucide-react';

import type { WeeklyPlanItem } from '@dakly/contracts/content-writing';
import { Button } from '@dakly/ui/button';

import { usePlanWeek } from '../api/plan-week';
import { kindLabel } from '../content-studio-labels';
import type { GenerateForm } from './generate-form-types';
import { formatWeekdayDate } from '@/lib/format-date';

// The plan is ideas, so each one is written through the form and its usual checks.
function writeIdea(form: GenerateForm, { kind, idea, title, productId }: WeeklyPlanItem) {
  form.setValue('kind', kind);
  form.setValue('idea', idea);
  form.setValue('notes', title);
  form.setValue('productId', productId ?? undefined);
}

export function WeeklyPlanCard({ form }: { form: GenerateForm }) {
  const plan = usePlanWeek();
  return (
    <section
      aria-labelledby="weekly-plan-heading"
      className="space-y-4 rounded-lg border border-border bg-surface p-4 md:p-5"
    >
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <h2 id="weekly-plan-heading" className="flex items-center gap-2 text-lg font-semibold">
            <CalendarRange aria-hidden="true" size={18} strokeWidth={1.75} /> Plan my week
          </h2>
          <p className="text-text-muted">
            Dakly suggests 3 to 7 post ideas for the next 7 days, from your newest products and
            festivals coming up. Uses 1 AI credit.
          </p>
        </div>
        <Button variant="secondary" loading={plan.isPending} onClick={() => plan.mutate()}>
          {plan.data ? (
            <RefreshCw aria-hidden="true" size={16} strokeWidth={1.75} />
          ) : (
            <Sparkles aria-hidden="true" size={16} strokeWidth={1.75} />
          )}
          {plan.data ? 'Plan again' : 'Plan my week'}
        </Button>
      </header>
      {plan.error && (
        <p role="alert" className="text-sm text-danger">
          {plan.error.message}
        </p>
      )}
      {plan.data && (
        <ul aria-label="Planned posts" className="divide-y divide-border">
          {plan.data.items.map((item, index) => (
            <PlanRow key={`${plan.data.aiRunId}-${index}`} item={item} form={form} />
          ))}
        </ul>
      )}
    </section>
  );
}

function PlanRow({ item, form }: { item: WeeklyPlanItem; form: GenerateForm }) {
  return (
    <li className="flex flex-wrap items-center gap-3 py-3 first:pt-0 last:pb-0">
      <div className="min-w-48 flex-1">
        <p className="font-medium wrap-anywhere">{item.title}</p>
        <p className="text-sm text-text-muted">
          {formatWeekdayDate(item.day)} · {kindLabel(item.kind)}
          {item.productName && ` · ${item.productName}`}
        </p>
      </div>
      <Button
        variant="secondary"
        className="px-3 text-sm"
        aria-label={`Write this: ${item.title}`}
        onClick={() => writeIdea(form, item)}
      >
        Write this
      </Button>
    </li>
  );
}
