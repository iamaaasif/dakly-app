'use client';

import { useId } from 'react';
import { useForm, type UseFormRegisterReturn } from 'react-hook-form';

import {
  shopBillingChangeSchema,
  type ShopBillingResponse,
} from '@dakly/contracts/admin-shop-billing';
import { Button } from '@dakly/ui/button';
import { Card } from '@dakly/ui/card';
import { Input } from '@dakly/ui/input';

import { useShopBillingChange } from '../api/shop-billing';

type Fields = { value: string; reason: string; confirmed: boolean };
type Props = { storeId: string; kind: 'trial' | 'plan'; plans: ShopBillingResponse['plans'] };

export function BillingChangeForm({ storeId, kind, plans }: Props) {
  const instance = useId();
  const form = useForm<Fields>({ defaultValues: { value: '', reason: '', confirmed: false } });
  const mutation = useShopBillingChange(storeId);
  const trial = kind === 'trial';
  const title = trial ? 'Extend trial' : 'Schedule plan change';

  function submit({ value, reason, confirmed }: Fields) {
    const change = parseBillingChange(kind, { value, reason, confirmed });
    if (!change.success) {
      form.setError('root', { message: 'Check the selected value, give a reason and confirm.' });
      return;
    }
    mutation.mutate(change.data, { onSuccess: () => form.reset() });
  }

  return (
    <Card className="space-y-3 p-4">
      <h3 className="font-semibold">{title}</h3>
      <form className="space-y-3" onSubmit={form.handleSubmit(submit)}>
        <BillingValueField
          trial={trial}
          id={`${instance}-value`}
          plans={plans}
          input={form.register('value')}
        />
        <label className="block" htmlFor={`${instance}-reason`}>
          Reason (10–1000 characters)
        </label>
        <Input
          id={`${instance}-reason`}
          required
          minLength={10}
          maxLength={1000}
          {...form.register('reason')}
        />
        <label className="flex items-start gap-2">
          <input type="checkbox" className="mt-1" required {...form.register('confirmed')} />
          <span>
            {trial
              ? 'I confirm the new trial end.'
              : 'I confirm the change starts with the next bill.'}
          </span>
        </label>
        <Button type="submit" loading={mutation.isPending}>
          {title}
        </Button>
        {form.formState.errors.root || mutation.error ? (
          <p role="alert">{form.formState.errors.root?.message ?? mutation.error?.message}</p>
        ) : null}
        {mutation.isSuccess ? (
          <p role="status">{trial ? 'Trial extended.' : 'Plan settings saved.'}</p>
        ) : null}
      </form>
    </Card>
  );
}

function parseBillingChange(kind: Props['kind'], { value, reason, confirmed }: Fields) {
  const instant = kind === 'trial' ? new Date(`${value}+06:00`) : null;
  const fields = instant
    ? { trialEndsAt: Number.isNaN(instant.getTime()) ? '' : instant.toISOString() }
    : { planCode: value };
  return shopBillingChangeSchema.safeParse({ kind, reason, confirmed, ...fields });
}
function BillingValueField({
  trial,
  id,
  plans,
  input,
}: {
  trial: boolean;
  id: string;
  plans: Props['plans'];
  input: UseFormRegisterReturn;
}) {
  return (
    <>
      <label className="block" htmlFor={id}>
        {trial ? 'New trial end (Asia/Dhaka)' : 'Plan for the next bill'}
      </label>
      {trial ? (
        <Input id={id} type="datetime-local" required {...input} />
      ) : (
        <select
          id={id}
          className="min-h-10 w-full rounded-md border border-input-border bg-surface p-2"
          required
          {...input}
        >
          <option value="">Choose a plan</option>
          {plans.map(({ code, name }) => (
            <option key={code} value={code}>
              {name}
            </option>
          ))}
        </select>
      )}
    </>
  );
}
