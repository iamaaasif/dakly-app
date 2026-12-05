import { ArrowLeft, ArrowRight, CalendarClock, Send, Sparkles } from 'lucide-react';
import Link from 'next/link';

import { Button } from '@dakly/ui/button';

import type { WizardStepId } from './wizard-steps';
import { useBrowserOnline } from '@/lib/use-browser-online';

const stepsRequiringConnection: readonly WizardStepId[] = ['type', 'publish'];

type WizardHeaderProps = {
  title: string;
  step: WizardStepId;
  backLabel: string | undefined;
  nextLabel: string;
  scheduling: boolean;
  pending: boolean;
  nextDisabled: boolean;
  backHref: string;
  onBack: () => void;
  onSaveDraft: () => void;
  onNext: () => void;
};

export function WizardHeader({
  title,
  step,
  backLabel,
  nextLabel,
  scheduling,
  pending,
  nextDisabled,
  backHref,
  onBack,
  onSaveDraft,
  onNext,
}: WizardHeaderProps) {
  const offline = !useBrowserOnline();
  return (
    <header className="flex flex-wrap items-center gap-x-3 gap-y-4">
      <Link
        href={backHref}
        aria-label="Back to My posts"
        className="inline-flex size-10 shrink-0 items-center justify-center rounded-md text-text hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
      >
        <ArrowLeft aria-hidden="true" size={20} strokeWidth={1.75} />
      </Link>
      <div className="min-w-0 flex-1">
        <h1 className="text-lg font-bold md:text-[1.5rem]">{title}</h1>
        <p className="truncate text-sm text-text-muted">
          With Dakly AI · Smart post management start here...
        </p>
      </div>
      <div className="flex gap-3 max-md:w-full [&>*]:max-md:flex-1">
        {backLabel && (
          <Button variant="secondary" disabled={pending} onClick={onBack}>
            <ArrowLeft aria-hidden="true" size={16} strokeWidth={1.75} /> {backLabel}
          </Button>
        )}
        <Button variant="secondary" disabled={pending || offline} onClick={onSaveDraft}>
          Save draft
        </Button>
        <Button
          loading={pending}
          disabled={nextDisabled || (offline && stepsRequiringConnection.includes(step))}
          onClick={onNext}
        >
          {step === 'type' && <Sparkles aria-hidden="true" size={16} strokeWidth={1.75} />}
          {step === 'publish' &&
            (scheduling ? (
              <CalendarClock aria-hidden="true" size={16} strokeWidth={1.75} />
            ) : (
              <Send aria-hidden="true" size={16} strokeWidth={1.75} />
            ))}
          {nextLabel}
          {step !== 'publish' && <ArrowRight aria-hidden="true" size={16} strokeWidth={1.75} />}
        </Button>
      </div>
    </header>
  );
}
