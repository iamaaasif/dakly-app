import { zodResolver } from '@hookform/resolvers/zod';
import { useContext, useState } from 'react';
import { FormProvider, useForm, type UseFormRegister } from 'react-hook-form';
import { z } from 'zod';

import { toAsciiDigits } from '@dakly/contracts/digits';
import { formatMoney } from '@dakly/contracts/money';
import {
  reconcileLegacyOrderAdvanceSchema,
  type LegacyOrderReconciliation,
  type ReconcileLegacyOrderAdvance,
} from '@dakly/contracts/payments';
import { takaInput } from '@dakly/contracts/products';
import { Button } from '@dakly/ui/button';
import { Dialog } from '@dakly/ui/dialog';
import { FormField } from '@dakly/ui/form-field';
import { Input } from '@dakly/ui/input';
import { QueryError } from '@dakly/ui/query-error';

import {
  useLegacyOrderReconciliation,
  useReconcileLegacyOrderAdvance,
  useRequestLegacyNagadCheck,
} from '../api/order-legacy-reconciliation';
import { SessionInteraction } from '@/components/session-interaction';
import { useSessionContext } from '@/lib/session-context';

const formSchema = reconcileLegacyOrderAdvanceSchema.extend({
  manualAdvancePaidPoisha: z
    .string()
    .transform(toAsciiDigits)
    .pipe(takaInput)
    .pipe(reconcileLegacyOrderAdvanceSchema.shape.manualAdvancePaidPoisha),
});

export function OrderLegacyReconciliation({ orderId }: { orderId: string }) {
  const { data } = useSessionContext();
  const enabled = data?.currentStore?.canRecordShopRefund === true;
  const query = useLegacyOrderReconciliation(orderId, enabled);
  const [saved, setSaved] = useState(false);
  if (!enabled) return null;
  if (saved)
    return (
      <p role="status" className="text-sm text-text">
        Advance breakdown saved.
      </p>
    );
  if (query.isError)
    return (
      <QueryError
        message="Could not check the earlier advance."
        onRetry={() => void query.refetch()}
      />
    );
  const result = query.data;
  if (result?.status === 'waiting_for_gateway') return <LegacyAdvanceWaiting orderId={orderId} />;
  if (result?.status !== 'needs_manual_evidence') return null;
  return (
    <LegacyAdvanceReview
      orderId={orderId}
      gatewayAdvancePoisha={result.gatewayAdvancePoisha}
      onSaved={() => setSaved(true)}
    />
  );
}

function LegacyAdvanceReview({
  orderId,
  gatewayAdvancePoisha,
  onSaved,
}: {
  orderId: string;
  gatewayAdvancePoisha: number;
  onSaved: () => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <section
      aria-label="Earlier advance"
      className="space-y-2 rounded-md border border-border p-3 text-sm"
    >
      <p className="font-medium text-text">Earlier advance</p>
      <p className="text-text-muted">
        Add the amount from the original shop record to the verified Nagad advance.
      </p>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        Review advance
      </Button>
      {open ? (
        <ReconcileAdvanceDialog
          orderId={orderId}
          gatewayAdvancePoisha={gatewayAdvancePoisha}
          onClose={() => setOpen(false)}
          onResult={(resolution) => {
            setOpen(false);
            if (resolution.status === 'reconciled') onSaved();
          }}
        />
      ) : null}
    </section>
  );
}

function LegacyAdvanceWaiting({ orderId }: { orderId: string }) {
  const request = useRequestLegacyNagadCheck(orderId);
  return (
    <section
      aria-label="Earlier advance"
      className="space-y-2 rounded-md border border-border p-3 text-sm"
    >
      <p className="font-medium text-text">Waiting for Nagad verification</p>
      <p className="text-text-muted">
        The order balance can be updated once Nagad confirms the earlier payment’s outcome.
      </p>
      <Button variant="secondary" onClick={() => request.mutate()} loading={request.isPending}>
        Request Nagad check
      </Button>
      {request.error ? (
        <p role="alert" className="text-danger">
          {request.error.message}
        </p>
      ) : null}
      {request.data ? (
        <p role="status" className="text-text-muted">
          {request.data.scheduledPayments
            ? 'Nagad verification requested.'
            : 'No new check was queued. A check may already be running, or the payment may need review.'}
        </p>
      ) : null}
    </section>
  );
}

function ReconcileAdvanceDialog({
  orderId,
  gatewayAdvancePoisha,
  onClose,
  onResult,
}: {
  orderId: string;
  gatewayAdvancePoisha: number;
  onClose: () => void;
  onResult: (result: LegacyOrderReconciliation) => void;
}) {
  const suspended = useContext(SessionInteraction);
  const mutation = useReconcileLegacyOrderAdvance(orderId, onResult);
  const form = useForm<z.input<typeof formSchema>, undefined, ReconcileLegacyOrderAdvance>({
    resolver: zodResolver(formSchema),
    defaultValues: { manualAdvancePaidPoisha: '', evidenceReference: '' },
  });
  return (
    <Dialog
      title="Reconcile an earlier advance"
      subtitle="Use the original shop order record or receipt for the manual amount."
      open
      suspended={suspended}
      onClose={onClose}
      closeDisabled={mutation.isPending}
    >
      <FormProvider {...form}>
        <form
          method="post"
          onSubmit={form.handleSubmit((input) => mutation.mutate(input))}
          className="space-y-4"
        >
          <dl className="bg-surface-subtle flex flex-wrap items-baseline justify-between gap-2 rounded-md p-3 text-sm">
            <dt className="text-text-muted">Verified Nagad advance</dt>
            <dd className="font-medium text-text">{formatMoney(gatewayAdvancePoisha)}</dd>
          </dl>
          <LegacyEvidenceFields register={form.register} disabled={mutation.isPending} />
          {mutation.error ? (
            <p role="alert" className="text-danger">
              {mutation.error.message}
            </p>
          ) : null}
          <div className="flex justify-end">
            <Button type="submit" loading={mutation.isPending}>
              Save advance breakdown
            </Button>
          </div>
        </form>
      </FormProvider>
    </Dialog>
  );
}

function LegacyEvidenceFields({
  register,
  disabled,
}: {
  register: UseFormRegister<z.input<typeof formSchema>>;
  disabled: boolean;
}) {
  return (
    <fieldset disabled={disabled} className="space-y-3">
      <FormField
        name="manualAdvancePaidPoisha"
        label="Original manual advance in taka"
        hint="Enter 0 if the original record confirms there was no manual advance."
      >
        {(props) => (
          <Input {...props} {...register('manualAdvancePaidPoisha')} inputMode="decimal" />
        )}
      </FormField>
      <FormField
        name="evidenceReference"
        label="Original record reference"
        hint="Enter the shop’s order record or receipt number."
      >
        {(props) => <Input {...props} {...register('evidenceReference')} />}
      </FormField>
    </fieldset>
  );
}
