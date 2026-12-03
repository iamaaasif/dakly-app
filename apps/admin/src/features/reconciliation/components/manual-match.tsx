'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, FormProvider, useForm } from 'react-hook-form';

import {
  settlementManualMatchSchema,
  type SettlementManualMatchInput,
} from '@dakly/contracts/admin-reconciliation';
import { Button } from '@dakly/ui/button';
import { Checkbox } from '@dakly/ui/checkbox';
import { FormField } from '@dakly/ui/form-field';
import { Input } from '@dakly/ui/input';

import { useMatchLine } from '../api/reconciliation';

export function ManualMatch({ lineId }: { lineId: string }) {
  const match = useMatchLine(lineId);
  const form = useForm<SettlementManualMatchInput>({
    resolver: zodResolver(settlementManualMatchSchema),
    defaultValues: { paymentIntentId: '', reason: '' },
  });
  return (
    <details className="space-y-3 border-t border-border pt-3">
      <summary className="cursor-pointer font-medium text-action">Match by hand</summary>
      <FormProvider {...form}>
        <form className="space-y-3" onSubmit={form.handleSubmit((values) => match.mutate(values))}>
          <FormField
            name="paymentIntentId"
            label="Dakly payment ID"
            hint="Use the ID of a verified payment with the same gateway and gross amount."
          >
            {(control) => <Input {...control} {...form.register('paymentIntentId')} />}
          </FormField>
          <FormField name="reason" label="Match reason">
            {(control) => <Input {...control} {...form.register('reason')} />}
          </FormField>
          <Controller
            control={form.control}
            name="confirmed"
            render={({ field }) => (
              <label className="flex items-start gap-2">
                <Checkbox
                  checked={field.value === true}
                  onCheckedChange={(checked) => field.onChange(checked === true ? true : undefined)}
                />
                I checked that this settlement line confirms the payment.
              </label>
            )}
          />
          {form.formState.errors.confirmed ? (
            <p role="alert" className="text-danger">
              {form.formState.errors.confirmed.message}
            </p>
          ) : null}
          {match.error ? (
            <p role="alert" className="text-danger">
              {match.error.message}
            </p>
          ) : null}
          <Button type="submit" loading={match.isPending}>
            Match payment
          </Button>
        </form>
      </FormProvider>
    </details>
  );
}
