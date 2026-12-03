'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';

import {
  changeStoreSettingsSchema,
  type ChangeStoreSettingsInput,
  type StoreSettingsResponse,
} from '@dakly/contracts/stores';
import { Button } from '@dakly/ui/button';
import { Card } from '@dakly/ui/card';
import { QueryError } from '@dakly/ui/query-error';
import { Skeleton } from '@dakly/ui/skeleton';

import { useChangeSettings } from '../api/change-settings';
import { useStoreSettings } from '../api/store-settings';
import { FormField } from '@/components/form-field';
import { formError } from '@/lib/form-error';

const fields = [
  { name: 'legalName', label: 'Billed to' },
  { name: 'address', label: 'Billing address' },
  { name: 'vatBin', label: 'BIN (optional)' },
] as const;

const emptyAsNull = (value: string | null) => value?.trim() || null;

function values({ legalName, address, vatBin }: StoreSettingsResponse) {
  return { legalName, address, vatBin };
}

export function BillingInformation({ editable }: { editable: boolean }) {
  const settings = useStoreSettings();
  return (
    <Card className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold">Billing information</h2>
        <p className="text-sm text-text-muted">Printed on new VAT invoices (Mushak-6.3).</p>
      </div>
      {settings.isError && (
        <QueryError
          message="Could not load billing information."
          onRetry={() => void settings.refetch()}
        />
      )}
      {settings.isPending && <Skeleton className="h-24 w-full" />}
      {settings.data && (
        <BillingInformationForm key={settings.data.id} editable={editable} store={settings.data} />
      )}
    </Card>
  );
}

function BillingInformationForm({
  editable,
  store,
}: {
  editable: boolean;
  store: StoreSettingsResponse;
}) {
  const change = useChangeSettings();
  const [saved, setSaved] = useState(false);
  const form = useForm<ChangeStoreSettingsInput>({
    resolver: zodResolver(changeStoreSettingsSchema),
    defaultValues: values(store),
  });
  return (
    <form
      className="space-y-4"
      onSubmit={form.handleSubmit(async (input) => {
        if (!editable || !form.formState.isDirty) return;
        setSaved(false);
        const patch = Object.fromEntries(
          fields
            .filter(({ name }) => form.formState.dirtyFields[name])
            .map(({ name }) => [name, input[name]]),
        );
        try {
          const result = await change.mutateAsync(patch);
          form.reset(values(result));
          setSaved(true);
        } catch (error) {
          formError(error, form.setError);
        }
      })}
    >
      <fieldset disabled={!editable || change.isPending} className="grid gap-4 sm:grid-cols-2">
        {fields.map(({ name, label }) => (
          <div key={name} className={name === 'address' ? 'sm:col-span-2' : undefined}>
            <FormField
              label={label}
              inputMode={name === 'vatBin' ? 'numeric' : undefined}
              field={form.register(name, { setValueAs: emptyAsNull })}
              error={form.formState.errors[name]}
            />
          </div>
        ))}
      </fieldset>
      {form.formState.errors.root?.message && (
        <p role="alert" className="text-danger">
          {form.formState.errors.root.message}
        </p>
      )}
      {saved && <p role="status">Billing information saved.</p>}
      {editable && (
        <Button type="submit" loading={change.isPending} disabled={!form.formState.isDirty}>
          Save billing information
        </Button>
      )}
    </form>
  );
}
