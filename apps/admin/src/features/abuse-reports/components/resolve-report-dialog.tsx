import { zodResolver } from '@hookform/resolvers/zod';
import { FormProvider, useForm, useFormContext, useWatch } from 'react-hook-form';

import {
  resolveAbuseReportSchema,
  type AbuseReportResponse,
  type ResolveAbuseReportInput,
} from '@dakly/contracts/abuse-reports';
import { Button } from '@dakly/ui/button';
import { Dialog } from '@dakly/ui/dialog';
import { FormField } from '@dakly/ui/form-field';
import { Textarea } from '@dakly/ui/textarea';

import { isClosedReport, useResolveAbuseReport } from '../api/resolve-abuse-report';

const decisions = {
  dismiss: { label: 'Dismiss report', effect: 'Save the reason in the staff audit log.' },
  warn: { label: 'Warn shop', effect: 'Send the warning to the shop owner in Dakly.' },
  pause_sending: {
    label: 'Pause campaign sending',
    effect: 'Stop campaign sending for this shop until staff lift the pause.',
  },
  suspend: {
    label: 'Suspend shop',
    effect: 'Stop sending and AI. The owner can still export shop data.',
  },
} satisfies Record<ResolveAbuseReportInput['action'], { label: string; effect: string }>;

type ResolveReportDialogProps = {
  report: AbuseReportResponse;
  onClose: (closedElsewhere: boolean) => void;
  onSaved: () => void;
};

export function ResolveReportDialog({ report, onClose, onSaved }: ResolveReportDialogProps) {
  const resolve = useResolveAbuseReport(report.storeId, report.id);
  const form = useForm<ResolveAbuseReportInput>({
    resolver: zodResolver(resolveAbuseReportSchema),
    shouldUnregister: true,
  });
  const action = useWatch({ control: form.control, name: 'action' });
  const label = decisions[action]?.label;
  const closed = isClosedReport(resolve.error);
  const close = () => onClose(closed);

  return (
    <Dialog
      title="Resolve abuse report"
      subtitle={`Shop ${report.storeId}`}
      open
      onClose={close}
      closeDisabled={resolve.isPending}
    >
      <FormProvider {...form}>
        <form
          method="post"
          className="space-y-4"
          onSubmit={form.handleSubmit((input) => resolve.mutate(input, { onSuccess: onSaved }))}
        >
          <fieldset disabled={resolve.isPending || closed} className="space-y-4">
            <ResolutionFields action={action} onActionChange={resolve.reset} />
          </fieldset>
          {resolve.error ? (
            <p className="text-danger" role="alert">
              {resolve.error.message}
            </p>
          ) : null}
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="secondary" disabled={resolve.isPending} onClick={close}>
              {closed ? 'Close' : 'Cancel'}
            </Button>
            {closed ? null : (
              <Button
                type="submit"
                variant={action === 'suspend' ? 'danger' : 'primary'}
                loading={resolve.isPending}
                disabled={!label}
              >
                {label ?? 'Save resolution'}
              </Button>
            )}
          </div>
        </form>
      </FormProvider>
    </Dialog>
  );
}

function ResolutionFields({
  action,
  onActionChange,
}: {
  action: ResolveAbuseReportInput['action'];
  onActionChange: () => void;
}) {
  const { register, resetField } = useFormContext<ResolveAbuseReportInput>();
  const decision = decisions[action];
  const reasonHint =
    action === 'suspend'
      ? 'The shop can see this reason. Enter 10 to 1000 characters.'
      : 'Enter 10 to 1000 characters for the staff audit log.';
  return (
    <>
      <FormField name="action" label="Action">
        {(control) => (
          <select
            {...control}
            {...register('action', {
              onChange: () => {
                resetField('confirmed');
                onActionChange();
              },
            })}
            className="h-10 w-full rounded-md border border-input-border bg-surface px-3 text-text"
          >
            <option value="">Choose an action</option>
            {Object.entries(decisions).map(([value, { label }]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        )}
      </FormField>
      {decision ? <p className="text-sm text-text-muted">{decision.effect}</p> : null}
      <FormField name="reason" label="Reason" hint={reasonHint}>
        {(control) => <Textarea {...control} {...register('reason')} />}
      </FormField>
      {action === 'warn' ? (
        <FormField
          name="message"
          label="Warning message"
          hint="The shop owner sees this message. Enter 10 to 1000 characters."
        >
          {(control) => <Textarea {...control} {...register('message')} />}
        </FormField>
      ) : null}
      {decision && action !== 'dismiss' ? <ConfirmResolution /> : null}
    </>
  );
}

function ConfirmResolution() {
  const { register } = useFormContext<ResolveAbuseReportInput>();
  return (
    <FormField name="confirmed" label="I confirm this action" hideLabel>
      {(control) => (
        <label className="flex min-h-10 items-center gap-3">
          <input
            {...control}
            {...register('confirmed')}
            type="checkbox"
            className="size-5 accent-action"
          />
          <span aria-hidden="true">I confirm this action</span>
        </label>
      )}
    </FormField>
  );
}
