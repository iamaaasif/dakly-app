'use client';
import { Check, ChevronDown, ChevronRight, Plus } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';

import type { SessionContext } from '@dakly/contracts/sessions';
import type { SetupChecklistResponse } from '@dakly/contracts/setup-checklist';
import { Button, buttonVariants } from '@dakly/ui/button';
import { Card } from '@dakly/ui/card';
import { cn } from '@dakly/ui/cn';

import { useHideSetupChecklist, useSetupChecklist } from '../api/setup-checklist';
import { setupStepCopy } from './setup-steps';
import { useSessionContext } from '@/lib/session-context';

export function SetupCard() {
  const store = useSessionContext().data?.currentStore;
  const { data } = useSetupChecklist(Boolean(store));
  const hide = useHideSetupChecklist();
  if (!store || !data || data.hidden) return null;

  const { steps } = data;
  if (!steps.length) return null;

  const doneCount = steps.filter(({ done }) => done).length;
  const allDone = doneCount === steps.length;
  const canHide = store.canChangeExtensions && steps.every(({ done }) => done);

  return (
    <Card
      aria-labelledby="setup-guide-title"
      role="region"
      className="shadow-xs @container overflow-hidden rounded-lg p-0"
    >
      <SetupCardHeader
        allDone={allDone}
        canHide={canHide}
        done={doneCount}
        total={steps.length}
        hiding={hide.isPending}
        onHide={() => hide.mutate()}
      />
      {hide.error && (
        <p role="alert" className="px-5 pt-4 text-sm text-danger">
          {hide.error.message}
        </p>
      )}
      <SetupSteps steps={steps} store={store} />
    </Card>
  );
}

function SetupSteps({
  steps,
  store,
}: {
  steps: SetupChecklistResponse['steps'];
  store: NonNullable<SessionContext['currentStore']>;
}) {
  const editable = {
    add_store_details: store.canEditStoreSettings,
    connect_channel: store.canEditStoreSettings,
    add_products: store.canEditProducts,
  };
  const recommended = steps.find(({ id, done }) => !done && editable[id])?.id;
  const [openStep, setOpenStep] = useState<keyof typeof setupStepCopy | null>();
  const activeStep = openStep === undefined ? recommended : openStep;

  return (
    <div className="grid items-start gap-5 p-4 sm:p-5 @min-[680px]:grid-cols-[1.15fr_1fr]">
      <ol aria-label="Setup steps" className="grid min-w-0 gap-2">
        {steps.map(({ id, done }, index) => (
          <SetupStepCard
            key={id}
            id={id}
            done={done}
            index={index}
            isNext={id === recommended}
            open={id === activeStep}
            onToggle={(open) => {
              if (open) {
                setOpenStep(id);
                return;
              }
              setOpenStep((current) => ((current ?? recommended) === id ? null : current));
            }}
            canEdit={editable[id]}
          />
        ))}
      </ol>
      {activeStep && (
        <div
          aria-hidden="true"
          className="hidden min-h-56 flex-col justify-center gap-2 rounded-lg bg-linear-to-br from-surface-muted to-blue-100 p-6 @min-[680px]:flex"
        >
          {setupStepCopy[activeStep].preview}
        </div>
      )}
    </div>
  );
}

function SetupStepCard(props: {
  id: keyof typeof setupStepCopy;
  done: boolean;
  index: number;
  isNext: boolean;
  open: boolean;
  onToggle: (open: boolean) => void;
  canEdit: boolean;
}) {
  const { id, done, index, isNext, open, onToggle, canEdit } = props;
  const copy = setupStepCopy[id];
  return (
    <li>
      <details
        name="dashboard-setup"
        open={open}
        onToggle={(event) => onToggle(event.currentTarget.open)}
        className="group rounded-lg border border-border bg-surface open:border-blue-200"
      >
        <summary className="flex min-h-11 list-none items-center gap-3 rounded-lg p-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus [&::-webkit-details-marker]:hidden">
          <span
            aria-hidden="true"
            className={cn(
              'grid size-6 shrink-0 place-items-center rounded-full text-xs font-semibold',
              done
                ? 'bg-success-soft text-success'
                : 'bg-primary-soft text-action-hover group-open:bg-action group-open:text-on-primary',
            )}
          >
            {done ? <Check size={14} /> : index + 1}
          </span>
          <h3 className="flex-1 font-semibold">{copy.title}</h3>
          {done && <span className="text-xs font-medium text-success">Done</span>}
          <ChevronDown
            className="shrink-0 text-text-muted group-open:rotate-180"
            size={16}
            aria-hidden="true"
          />
        </summary>
        <div className="space-y-3 px-3 pb-3 sm:pl-12">
          <p className="text-sm text-text-muted">{copy.hint}</p>
          <SetupStepAction id={id} done={done} canEdit={canEdit} isNext={isNext} />
        </div>
      </details>
    </li>
  );
}

function SetupStepAction({
  id,
  done,
  canEdit,
  isNext,
}: {
  id: keyof typeof setupStepCopy;
  done: boolean;
  canEdit: boolean;
  isNext: boolean;
}) {
  if (done) return null;
  if (!canEdit) return null;
  const copy = setupStepCopy[id];
  return (
    <Link
      href={copy.href}
      className={cn(
        buttonVariants({ variant: isNext ? 'primary' : 'secondary' }),
        !isNext && 'border-inverse bg-inverse text-on-primary hover:bg-inverse/85',
      )}
    >
      {id === 'add_products' && <Plus aria-hidden="true" size={16} />}
      {copy.button}
      {id !== 'add_products' && <ChevronRight aria-hidden="true" size={16} />}
    </Link>
  );
}

function SetupProgress({ done, total }: { done: number; total: number }) {
  return (
    <div className="flex items-center gap-3">
      <div
        role="progressbar"
        aria-label="Setup progress"
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={done}
        className="h-1.5 w-28 overflow-hidden rounded-full bg-surface-muted"
      >
        <div
          className="h-full rounded-full bg-action"
          style={{ width: `${total ? (done / total) * 100 : 0}%` }}
        />
      </div>
      <span className="text-base font-medium">
        {done} of {total} done
      </span>
    </div>
  );
}

function SetupCardHeader(props: {
  allDone: boolean;
  canHide: boolean;
  done: number;
  total: number;
  hiding: boolean;
  onHide: () => void;
}) {
  const { allDone, canHide, done, total, hiding, onHide } = props;
  return (
    <div className="flex flex-col justify-between gap-3 border-b border-border bg-surface px-4 py-5 sm:px-6 @min-[680px]:flex-row @min-[680px]:items-center">
      <div>
        <h2 id="setup-guide-title" className="text-lg font-bold tracking-tight">
          {allDone ? 'You’re all set' : `Get started in ${total} ${total === 1 ? 'step' : 'steps'}`}
        </h2>
        <p className="text-sm text-text-muted">
          {allDone
            ? 'Dakly is ready to grow your sales.'
            : 'Finish these steps so Dakly can start answering customers and taking orders.'}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <SetupProgress done={done} total={total} />
        {canHide && (
          <Button variant="secondary" loading={hiding} onClick={onHide}>
            Hide guide
          </Button>
        )}
      </div>
    </div>
  );
}
