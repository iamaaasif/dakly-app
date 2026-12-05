'use client';

import { ArrowLeft, ArrowRight } from 'lucide-react';
import Link from 'next/link';
import type { FormEventHandler, ReactNode } from 'react';

import type { CampaignChannel } from '@dakly/contracts/campaigns';
import { Button } from '@dakly/ui/button';

import { campaignChannelLabels } from '../campaign-labels';
import { CampaignPageHeader } from './campaign-page-header';
import { CampaignStepper, useCampaignStep } from './campaign-steps';

// The frame every saved draft shares: header, step bar, form card with Back and Continue, and the
// preview column. Each channel supplies the fields and what the side column shows.
type Step = ReturnType<typeof useCampaignStep>['step'];

type ShellProps = {
  title: string;
  channel: CampaignChannel;
  formId: string;
  onSubmit: FormEventHandler<HTMLFormElement>;
  onSaveDraft: () => void;
  saving: boolean;
  canSave: boolean;
  finishBlocked: boolean;
  busy: boolean;
  error?: string;
  message?: string;
  fields: (step: Step) => ReactNode;
  side: (step: Step) => ReactNode;
};

export function CampaignDraftShell({
  title,
  channel,
  formId,
  onSubmit,
  onSaveDraft,
  saving,
  canSave,
  finishBlocked,
  busy,
  error,
  message,
  fields,
  side,
}: ShellProps) {
  const { step, previous, nextLabel, hrefFor } = useCampaignStep();
  const sideColumn = side(step);
  return (
    <div className="space-y-6">
      <CampaignPageHeader
        title={title}
        subtitle="AI campaign builder · nothing is sent until you approve"
        action={
          <StepActions
            formId={formId}
            previous={previous && hrefFor(previous)}
            nextLabel={nextLabel}
            finishBlocked={finishBlocked}
            saving={saving}
            canSave={canSave}
            onSaveDraft={onSaveDraft}
          />
        }
      />
      <CampaignStepper current={step} hrefFor={hrefFor} />
      <div
        className={
          sideColumn ? 'grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]' : undefined
        }
      >
        <form
          id={formId}
          onSubmit={onSubmit}
          className="min-w-0 space-y-4 rounded-lg border border-border bg-surface p-5"
        >
          <fieldset className="min-w-0 space-y-4" disabled={busy}>
            {fields(step)}
          </fieldset>
          <FormStatus error={error} message={message} />
        </form>
        {sideColumn && (
          <SideColumn step={step} channel={channel}>
            {sideColumn}
          </SideColumn>
        )}
      </div>
    </div>
  );
}

// Back, Save draft and Continue sit in the page header, as in the design. Continue is a submit
// button for the form below, so it saves the step before it moves on.
function StepActions({
  formId,
  previous,
  nextLabel,
  finishBlocked,
  saving,
  canSave,
  onSaveDraft,
}: {
  formId: string;
  previous?: string;
  nextLabel?: string;
  finishBlocked: boolean;
  saving: boolean;
  canSave: boolean;
  onSaveDraft: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {previous && (
        <Link
          href={previous}
          className="inline-flex min-h-10 items-center gap-2 rounded-md border border-border-strong px-4 font-medium hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        >
          <ArrowLeft aria-hidden="true" size={16} strokeWidth={1.75} />
          Back
        </Link>
      )}
      <Button variant="secondary" loading={saving} disabled={!canSave} onClick={onSaveDraft}>
        Save draft
      </Button>
      <Button type="submit" form={formId} loading={saving} disabled={!nextLabel && finishBlocked}>
        {nextLabel ? `Continue to ${nextLabel}` : 'Approve and launch'}
        {nextLabel && <ArrowRight aria-hidden="true" size={16} strokeWidth={1.75} />}
      </Button>
    </div>
  );
}

function SideColumn({
  step,
  channel,
  children,
}: {
  step: Step;
  channel: CampaignChannel;
  children: ReactNode;
}) {
  if (step !== 'content' && step !== 'schedule') return <div className="min-w-0">{children}</div>;
  return (
    <div className="min-w-0 space-y-3 rounded-lg border border-border bg-surface p-5">
      <p className="text-sm font-medium text-text-muted">
        Live preview · {campaignChannelLabels[channel]}
      </p>
      {children}
    </div>
  );
}

function FormStatus({ error, message }: { error?: string; message?: string }) {
  return (
    <>
      {error && (
        <p role="alert" className="text-danger">
          {error}
        </p>
      )}
      {message && <p role="status">{message}</p>}
    </>
  );
}
