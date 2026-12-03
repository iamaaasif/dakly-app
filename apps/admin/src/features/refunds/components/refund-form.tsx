'use client';
import { zodResolver } from '@hookform/resolvers/zod';
import { useId, useState } from 'react';
import { Controller, useForm, type UseFormReturn } from 'react-hook-form';

import type { RefundablePayment, RefundResponse } from '@dakly/contracts/admin-refunds';
import { formatMoney } from '@dakly/contracts/money';
import { Button } from '@dakly/ui/button';
import { Checkbox } from '@dakly/ui/checkbox';
import { Input } from '@dakly/ui/input';

import { useIssueRefund, type RefundTarget } from '../api/refunds';
import {
  manualRefundFormSchema,
  refundFormSchema,
  takaTextToPoisha,
  type RefundFormValues,
} from './refund-form-schema';

function ConfirmField({
  form,
  gateway,
  isManual,
}: {
  form: UseFormReturn<RefundFormValues>;
  gateway: string;
  isManual: boolean;
}) {
  return (
    <Controller
      control={form.control}
      name="confirmed"
      render={({ field }) => (
        <label className="flex items-start gap-2">
          <Checkbox
            checked={field.value === true}
            onCheckedChange={(checked) => field.onChange(checked === true ? true : undefined)}
          />
          <span>
            {isManual
              ? `I refunded this in the ${gateway} merchant panel.`
              : `Send this refund to ${gateway} now.`}{' '}
            It is recorded in staff and shop history and cannot be undone.
          </span>
        </label>
      )}
    />
  );
}

function RefundResult({ result }: { result: RefundResponse }) {
  if (result.status === 'failed')
    return <p role="status">The refund failed. The reserved amount was released.</p>;
  return (
    <p role="status">
      {result.status === 'succeeded' || result.status === 'recorded_manually'
        ? `Refunded ${formatMoney(result.amountPoisha)}.`
        : 'The gateway did not answer. The amount stays reserved until reconciliation checks it.'}
    </p>
  );
}

type RefundFormProps = { target: RefundTarget; payment: RefundablePayment };

export function RefundForm({ target, payment }: RefundFormProps) {
  const isManual = payment.gateway === 'nagad';
  const issue = useIssueRefund(target, payment.id, isManual);
  // One key per attempt: a double click or a retry returns the first refund, never a second one.
  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID());
  const form = useForm<RefundFormValues>({
    resolver: zodResolver(isManual ? manualRefundFormSchema : refundFormSchema),
    defaultValues: { amount: '', reason: '', gatewayReference: '' },
  });
  const submit = form.handleSubmit((values) =>
    issue.mutate(
      {
        amountPoisha: takaTextToPoisha(values.amount),
        reason: values.reason,
        idempotencyKey,
        confirmed: true,
        ...(isManual ? { gatewayReference: values.gatewayReference } : {}),
      },
      {
        onSuccess: () => {
          setIdempotencyKey(crypto.randomUUID());
          form.reset();
        },
      },
    ),
  );
  const id = useId();
  return (
    <form className="space-y-3" onSubmit={submit}>
      <label htmlFor={`${id}-amount`}>
        Refund amount in taka (up to {formatMoney(payment.refundablePoisha)})
      </label>
      <Input id={`${id}-amount`} inputMode="decimal" {...form.register('amount')} />
      <label htmlFor={`${id}-reason`}>Reason (10–1000 characters)</label>
      <Input id={`${id}-reason`} {...form.register('reason')} />
      {isManual ? (
        <>
          <label htmlFor={`${id}-reference`}>Reference from the {payment.gateway} panel</label>
          <Input id={`${id}-reference`} {...form.register('gatewayReference')} />
        </>
      ) : null}
      <ConfirmField form={form} gateway={payment.gateway} isManual={isManual} />
      {Object.entries(form.formState.errors).map(([name, error]) => (
        <p role="alert" key={name} className="text-danger">
          {error.message}
        </p>
      ))}
      <Button type="submit" variant="danger" loading={issue.isPending}>
        {isManual ? 'Record refund' : 'Refund'}
      </Button>
      {issue.error ? (
        <p role="alert" className="text-danger">
          {issue.error.message}
        </p>
      ) : null}
      {issue.data ? <RefundResult result={issue.data} /> : null}
    </form>
  );
}
