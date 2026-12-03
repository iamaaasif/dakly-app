import { zodResolver } from '@hookform/resolvers/zod';
import { FormProvider, useForm } from 'react-hook-form';

import {
  type CreateCustomerAddressFormValues,
  type CreateCustomerAddressInput,
  createCustomerAddressSchema,
  type CustomerAddressResponse,
} from '@dakly/contracts/customer-addresses';
import { Badge } from '@dakly/ui/badge';
import { Button } from '@dakly/ui/button';
import { FormField } from '@dakly/ui/form-field';
import { Input } from '@dakly/ui/input';
import { useToast } from '@dakly/ui/toast';

import {
  useAddCustomerAddress,
  useChangeCustomerAddress,
  useCustomerAddresses,
  useRemoveCustomerAddress,
} from '../api/customer-addresses';
import { AddressAreaField } from './address-area-field';
import { PartEmpty, PartError, RowsSkeleton } from './profile-parts';
import { formError } from '@/lib/form-error';

const addressMessages: Record<string, string> = {
  label: 'Give the address a short name, such as Home.',
  addressLine: 'Write the address.',
};

export function ProfileAddresses({ contactId, canEdit }: { contactId: string; canEdit: boolean }) {
  const addresses = useCustomerAddresses(contactId);
  if (addresses.error)
    return <PartError error={addresses.error} onRetry={() => void addresses.refetch()} />;
  if (addresses.isPending) return <RowsSkeleton label="Loading addresses" rows={2} />;
  return (
    <div className="space-y-3">
      {addresses.data.map((address) => (
        <AddressCard key={address.id} contactId={contactId} address={address} canEdit={canEdit} />
      ))}
      {!addresses.data.length ? <PartEmpty>No saved addresses yet.</PartEmpty> : null}
      {canEdit ? <AddAddressForm contactId={contactId} /> : null}
    </div>
  );
}

function AddressCard({
  contactId,
  address,
  canEdit,
}: {
  contactId: string;
  address: CustomerAddressResponse;
  canEdit: boolean;
}) {
  const change = useChangeCustomerAddress(contactId);
  const remove = useRemoveCustomerAddress(contactId);
  const areaLabel = addressAreaLabel(address);
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-border px-3 py-2.5">
      <div className="min-w-0">
        <p className="flex items-center gap-2 font-medium">
          {address.label}
          {address.isDefault ? <Badge variant="info">Default</Badge> : null}
        </p>
        <p className="text-base break-words">{address.addressLine}</p>
        {areaLabel ? <p className="text-sm text-text-muted">{areaLabel}</p> : null}
      </div>
      {canEdit ? (
        <div className="flex gap-2">
          {address.isDefault ? null : (
            <Button
              variant="secondary"
              loading={change.isPending}
              onClick={() => change.mutate({ addressId: address.id, change: { isDefault: true } })}
            >
              Make default
            </Button>
          )}
          <Button
            variant="secondary"
            loading={remove.isPending}
            onClick={() => remove.mutate(address.id)}
          >
            Remove
          </Button>
        </div>
      ) : null}
    </div>
  );
}

function addressAreaLabel({ area, district }: CustomerAddressResponse) {
  if (area?.kind === 'upazila') return `${area.name}, ${area.districtName}`;
  return area?.districtName ?? district;
}

function AddAddressForm({ contactId }: { contactId: string }) {
  const add = useAddCustomerAddress(contactId);
  const showToast = useToast();
  const form = useForm<CreateCustomerAddressFormValues, unknown, CreateCustomerAddressInput>({
    resolver: zodResolver(createCustomerAddressSchema, {
      error: (issue) => addressMessages[String(issue.path?.[0])],
    }),
    defaultValues: { label: '', addressLine: '', district: '', bdAreaId: null, isDefault: false },
  });
  const onSubmit = form.handleSubmit((input) =>
    add.mutate(input, {
      onSuccess: () => {
        form.reset();
        showToast('Address saved');
      },
      onError: (error) => formError(error, form.setError),
    }),
  );
  return (
    <FormProvider {...form}>
      <form onSubmit={onSubmit} className="space-y-3 border-t border-border pt-4">
        <h3 className="font-semibold">Add an address</h3>
        <FormField name="label" label="Name">
          {(control) => <Input {...control} placeholder="Home" {...form.register('label')} />}
        </FormField>
        <FormField name="addressLine" label="Address">
          {(control) => <Input {...control} {...form.register('addressLine')} />}
        </FormField>
        <AddressAreaField />
        <FormField name="district" label="District" optional>
          {(control) => (
            <Input
              {...control}
              {...form.register('district', {
                onChange: () => form.setValue('bdAreaId', null),
                setValueAs: (value: string | null) => value?.trim() || null,
              })}
            />
          )}
        </FormField>
        {form.formState.errors.root ? (
          <p role="alert" className="text-danger">
            {form.formState.errors.root.message}
          </p>
        ) : null}
        <Button type="submit" variant="secondary" loading={add.isPending}>
          Save address
        </Button>
      </form>
    </FormProvider>
  );
}
