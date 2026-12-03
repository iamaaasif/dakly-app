'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { Controller, useForm, type UseFormReturn } from 'react-hook-form';

import {
  changeStoreSettingsSchema,
  type ChangeStoreSettingsInput,
  type StoreSettingsResponse,
} from '@dakly/contracts/stores';
import { Button } from '@dakly/ui/button';
import { Card } from '@dakly/ui/card';
import { QueryError } from '@dakly/ui/query-error';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@dakly/ui/select';
import { Skeleton } from '@dakly/ui/skeleton';

import { useChangeSettings } from '../api/change-settings';
import { useStoreSettings } from '../api/store-settings';
import { FormField } from '@/components/form-field';
import { districts } from '@/lib/districts';
import { formError } from '@/lib/form-error';

const fields = [
  { name: 'legalName', label: 'Billed to' },
  { name: 'email', label: 'Send invoices to' },
  { name: 'address', label: 'Billing address' },
  { name: 'district', label: 'District' },
  { name: 'vatBin', label: 'BIN (optional)' },
] as const;

const emptyAsNull = (value: string | null) => value?.trim() || null;

function values({ legalName, email, address, district, vatBin }: StoreSettingsResponse) {
  return { legalName, email, address, district, vatBin };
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
      <BillingFields form={form} disabled={!editable || change.isPending} />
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

function BillingFields({
  form,
  disabled,
}: {
  form: UseFormReturn<ChangeStoreSettingsInput>;
  disabled: boolean;
}) {
  return (
    <fieldset disabled={disabled} className="grid gap-4 sm:grid-cols-2">
      {fields.map(({ name, label }) =>
        name === 'district' ? (
          <DistrictField key={name} form={form} disabled={disabled} />
        ) : (
          <div key={name} className={name === 'address' ? 'sm:col-span-2' : undefined}>
            <FormField
              label={label}
              type={name === 'email' ? 'email' : undefined}
              inputMode={name === 'vatBin' ? 'numeric' : undefined}
              field={form.register(name, { setValueAs: emptyAsNull })}
              error={form.formState.errors[name]}
            />
          </div>
        ),
      )}
    </fieldset>
  );
}

function DistrictField({
  form,
  disabled,
}: {
  form: UseFormReturn<ChangeStoreSettingsInput>;
  disabled: boolean;
}) {
  return (
    <Controller
      control={form.control}
      name="district"
      render={({ field, fieldState }) => (
        <div className="space-y-2">
          <label htmlFor="billing-district" className="block font-semibold">
            District
          </label>
          <Select
            disabled={disabled}
            value={field.value ?? ''}
            onValueChange={(district) => field.onChange(district === '__clear' ? null : district)}
          >
            <SelectTrigger
              id="billing-district"
              ref={field.ref}
              onBlur={field.onBlur}
              aria-invalid={Boolean(fieldState.error)}
            >
              <SelectValue placeholder="Choose district" />
            </SelectTrigger>
            <SelectContent position="popper" className="max-h-64">
              <SelectItem value="__clear">No district</SelectItem>
              {field.value && !districts.some((district) => district === field.value) && (
                <SelectItem value={field.value}>{field.value}</SelectItem>
              )}
              {districts.map((district) => (
                <SelectItem key={district} value={district}>
                  {district}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {fieldState.error && (
            <p role="alert" className="text-danger">
              {fieldState.error.message}
            </p>
          )}
        </div>
      )}
    />
  );
}
