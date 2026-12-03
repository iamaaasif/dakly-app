'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import {
  Controller,
  FormProvider,
  useForm,
  useFormContext,
  type UseFormReturn,
} from 'react-hook-form';

import {
  connectNagadShopSchema,
  gatewayModes,
  replaceNagadShopSchema,
  type ConnectNagadShop,
  type NagadShopCredential,
  type ReplaceNagadShop,
} from '@dakly/contracts/payments';
import { Badge } from '@dakly/ui/badge';
import { Button } from '@dakly/ui/button';
import { Card } from '@dakly/ui/card';
import { FormField } from '@dakly/ui/form-field';
import { Input } from '@dakly/ui/input';
import { QueryError } from '@dakly/ui/query-error';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@dakly/ui/select';
import { Skeleton } from '@dakly/ui/skeleton';
import { Textarea } from '@dakly/ui/textarea';

import { useConnectShopNagad, useReplaceShopNagad, useShopNagadAccounts } from '../api/shop-nagad';
import { useCanChangeBilling } from '../billing-data';
import { SessionDialog } from '@/components/session-dialog';
import { SettingsWorkspace } from '@/components/settings-workspace';
import { formError } from '@/lib/form-error';

type Mode = ConnectNagadShop['mode'];
const modeNames = { live: 'Live', sandbox: 'Sandbox' };
const accountStatus = {
  connected: 'Connected',
  needs_attention: 'Needs attention',
  disconnected: 'Disconnected',
};
const keyFields = [
  { name: 'merchantPrivateKey', label: 'Merchant private key' },
  { name: 'nagadPublicKey', label: 'Nagad public key' },
] as const;

export function ShopNagadSettings() {
  const editable = useCanChangeBilling();
  const query = useShopNagadAccounts();
  const available = gatewayModes.filter(
    (mode) => !query.data?.accounts.some((account) => account.mode === mode),
  );
  const defaultMode = available[0];

  return (
    <SettingsWorkspace active="shop-payments">
      <Card className="space-y-5">
        <div>
          <h2 className="text-lg font-semibold">Shop payments</h2>
          <p className="text-sm text-text-muted">
            Connect your shop’s Nagad account to accept order payments.
          </p>
        </div>
        {query.isError && (
          <QueryError
            message="Could not load Nagad accounts."
            onRetry={() => void query.refetch()}
          />
        )}
        {query.isPending && <Skeleton className="h-48 w-full" />}
        {query.data && (
          <>
            <CallbackAddress url={query.data.callbackUrl} />
            <NagadAccounts accounts={query.data.accounts} editable={editable} />
            {editable && defaultMode && (
              <NagadConnectForm key={defaultMode} available={available} defaultMode={defaultMode} />
            )}
          </>
        )}
      </Card>
    </SettingsWorkspace>
  );
}

function CallbackAddress({ url }: { url: string }) {
  const [message, setMessage] = useState('');
  return (
    <div className="space-y-2">
      <p className="text-sm font-medium">Callback URL</p>
      <p className="text-sm text-text-muted">Register this URL in your Nagad merchant panel.</p>
      <div className="flex flex-wrap items-center gap-2">
        <code className="min-w-0 flex-1 rounded-md bg-surface-muted p-3 text-sm break-all">
          {url}
        </code>
        <Button
          type="button"
          variant="secondary"
          onClick={() => {
            void navigator.clipboard.writeText(url).then(
              () => setMessage('Callback URL copied.'),
              () => setMessage('Select the URL to copy it.'),
            );
          }}
        >
          Copy
        </Button>
      </div>
      <p role="status" className="text-sm text-text-muted">
        {message}
      </p>
    </div>
  );
}

function NagadConnectForm({ available, defaultMode }: { available: Mode[]; defaultMode: Mode }) {
  const connection = useConnectShopNagad();
  const form = useForm<ConnectNagadShop>({
    resolver: zodResolver(connectNagadShopSchema),
    defaultValues: {
      mode: defaultMode,
      merchantId: '',
      merchantPrivateKey: '',
      nagadPublicKey: '',
    },
  });
  const submit = form.handleSubmit(async (input) => {
    try {
      await connection.mutateAsync(input);
      form.reset();
      connection.reset();
    } catch (error) {
      formError(error, form.setError);
      connection.reset();
    }
  });
  return (
    <FormProvider {...form}>
      <form method="post" onSubmit={submit} className="space-y-4">
        <fieldset disabled={connection.isPending} className="grid gap-4">
          <NagadModeField form={form} available={available} disabled={connection.isPending} />
          <NagadCredentialFields />
        </fieldset>
        <NagadFormError />
        <Button type="submit" loading={connection.isPending}>
          Connect Nagad
        </Button>
      </form>
    </FormProvider>
  );
}

function NagadAccounts({
  accounts,
  editable,
}: {
  accounts: NagadShopCredential[];
  editable: boolean;
}) {
  const [replacement, setReplacement] = useState<NagadShopCredential>();
  const [message, setMessage] = useState('');
  return (
    <>
      <ul className="divide-y divide-border">
        {accounts.map((account) => (
          <li
            key={account.mode}
            className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm"
          >
            <span>{modeNames[account.mode]}</span>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={account.status === 'connected' ? 'success' : 'warning'}>
                {accountStatus[account.status]}
              </Badge>
              {editable && account.status !== 'disconnected' && (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  aria-label={`Replace ${modeNames[account.mode]} keys`}
                  onClick={() => {
                    setMessage('');
                    setReplacement(account);
                  }}
                >
                  Replace keys
                </Button>
              )}
            </div>
          </li>
        ))}
      </ul>
      {message && (
        <p role="status" className="text-sm text-success">
          {message}
        </p>
      )}
      {replacement && (
        <NagadReplaceDialog
          key={replacement.id}
          account={replacement}
          onClose={() => setReplacement(undefined)}
          onSuccess={() => {
            setMessage(`${modeNames[replacement.mode]} keys replaced.`);
            setReplacement(undefined);
          }}
        />
      )}
    </>
  );
}

function NagadReplaceDialog({
  account,
  onClose,
  onSuccess,
}: {
  account: NagadShopCredential;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const replacement = useReplaceShopNagad(account.id);
  const form = useForm<ReplaceNagadShop>({
    resolver: zodResolver(replaceNagadShopSchema),
    defaultValues: { merchantId: '', merchantPrivateKey: '', nagadPublicKey: '' },
  });
  const submit = form.handleSubmit(async (input) => {
    try {
      await replacement.mutateAsync(input);
      form.reset();
      onSuccess();
    } catch (error) {
      formError(error, form.setError);
    } finally {
      replacement.reset();
    }
  });
  return (
    <SessionDialog
      open
      title={`Replace ${modeNames[account.mode]} Nagad keys`}
      onClose={onClose}
      closeDisabled={replacement.isPending}
      className="w-[calc(100%-2rem)] p-4 sm:p-5"
    >
      <p className="mb-4 text-sm text-text-muted">
        Recreate payment links whose checkout hasn’t started. Customers already paying can continue.
      </p>
      <FormProvider {...form}>
        <form method="post" onSubmit={submit} className="space-y-4">
          <fieldset disabled={replacement.isPending} className="grid gap-4">
            <NagadCredentialFields />
          </fieldset>
          <NagadFormError />
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              disabled={replacement.isPending}
              onClick={onClose}
            >
              Cancel
            </Button>
            <Button type="submit" loading={replacement.isPending}>
              Replace keys
            </Button>
          </div>
        </form>
      </FormProvider>
    </SessionDialog>
  );
}

function NagadFormError() {
  const {
    formState: { errors },
  } = useFormContext<ReplaceNagadShop>();
  return errors.root?.message ? (
    <p className="text-sm text-danger" role="alert">
      {errors.root.message}
    </p>
  ) : null;
}

function NagadCredentialFields() {
  const { register } = useFormContext<ReplaceNagadShop>();
  return (
    <>
      <FormField name="merchantId" label="Merchant ID">
        {(control) => <Input {...control} {...register('merchantId')} autoComplete="off" />}
      </FormField>
      {keyFields.map(({ name, label }) => (
        <FormField key={name} name={name} label={label}>
          {(control) => (
            <Textarea
              {...control}
              {...register(name)}
              rows={3}
              autoComplete="off"
              spellCheck={false}
            />
          )}
        </FormField>
      ))}
    </>
  );
}

function NagadModeField({
  form,
  available,
  disabled,
}: {
  form: UseFormReturn<ConnectNagadShop>;
  available: Mode[];
  disabled: boolean;
}) {
  return (
    <Controller
      name="mode"
      control={form.control}
      render={({ field }) => (
        <FormField name="mode" label="Mode">
          {(control) => (
            <Select
              name={field.name}
              value={field.value}
              onValueChange={field.onChange}
              disabled={disabled}
            >
              <SelectTrigger {...control} onBlur={field.onBlur} ref={field.ref}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {gatewayModes.map((mode) => (
                  <SelectItem key={mode} value={mode} disabled={!available.includes(mode)}>
                    {modeNames[mode]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </FormField>
      )}
    />
  );
}
