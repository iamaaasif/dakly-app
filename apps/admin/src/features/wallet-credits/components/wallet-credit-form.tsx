'use client';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm, type UseFormReturn } from 'react-hook-form';

import { Button } from '@dakly/ui/button';
import { Card } from '@dakly/ui/card';
import { Input } from '@dakly/ui/input';

import { useWalletCreditPreview } from '../api/wallet-credits';
import { ConfirmWalletCredit } from './confirm-wallet-credit';
import {
  toCreditRequest,
  walletCreditFormSchema,
  type WalletCreditFormValues,
} from './wallet-credit-schema';

function CreditFields({ form }: { form: UseFormReturn<WalletCreditFormValues> }) {
  return (
    <>
      <label htmlFor="credit-wallet">Wallet</label>
      <select
        id="credit-wallet"
        className="min-h-10 w-full rounded-md border border-input-border bg-surface p-2"
        {...form.register('wallet')}
      >
        <option value="sms_credits">SMS credits</option>
        <option value="whatsapp_poisha">WhatsApp balance</option>
      </select>
      <label htmlFor="credit-amount">
        {form.watch('wallet') === 'whatsapp_poisha'
          ? 'Amount (whole taka)'
          : 'Number of SMS credits'}
      </label>
      <Input
        id="credit-amount"
        type="number"
        inputMode="numeric"
        {...form.register('amount', { valueAsNumber: true })}
      />
      <label htmlFor="credit-reason">Reason (10–1000 characters)</label>
      <Input id="credit-reason" {...form.register('reason')} />
      {form.formState.errors.amount ? (
        <p role="alert">Enter a whole number of at least 1.</p>
      ) : null}
      {form.formState.errors.reason ? (
        <p role="alert">Give a reason of 10 to 1000 characters.</p>
      ) : null}
    </>
  );
}

export function WalletCreditForm({ storeId }: { storeId: string }) {
  const preview = useWalletCreditPreview(storeId);
  const form = useForm<WalletCreditFormValues>({
    resolver: zodResolver(walletCreditFormSchema),
    defaultValues: { wallet: 'sms_credits', reason: '' },
  });
  return (
    <Card className="space-y-4">
      <h2 className="text-lg font-semibold">Credit a wallet</h2>
      <p>
        Adds SMS credits or WhatsApp balance without a payment. You see the effect first and confirm
        it within five minutes.
      </p>
      <form
        className="space-y-3"
        onSubmit={form.handleSubmit((values) => preview.mutate(toCreditRequest(values)))}
      >
        <CreditFields form={form} />
        <Button type="submit" loading={preview.isPending}>
          Review credit
        </Button>
        {preview.error ? <p role="alert">{preview.error.message}</p> : null}
      </form>
      {preview.data ? (
        <ConfirmWalletCredit
          key={preview.data.effect.id}
          storeId={storeId}
          preview={preview.data}
          onClose={() => {
            preview.reset();
            form.reset();
          }}
        />
      ) : null}
    </Card>
  );
}
