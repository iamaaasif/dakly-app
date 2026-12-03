import { useQuery } from '@tanstack/react-query';
import { useFormContext, useWatch } from 'react-hook-form';

import type { CustomerAddressResponse } from '@dakly/contracts/customer-addresses';
import type { CreateOrderValues } from '@dakly/contracts/orders';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@dakly/ui/select';

import { useSessionContext } from '@/lib/session-context';
import { useStoreRequest } from '@/lib/store-request';

function useOrderSavedAddresses() {
  const { request, contextTag } = useStoreRequest();
  const { control } = useFormContext<CreateOrderValues>();
  const { data: session } = useSessionContext();
  const [buyer, isBuyer, line, areaId] = useWatch({
    control,
    name: ['buyer', 'recipient.isBuyer', 'recipient.address', 'recipient.areaId'],
  });
  const contactId = buyer && 'contactId' in buyer ? buyer.contactId : undefined;
  const enabled = Boolean(
    isBuyer && contactId && contextTag && session?.currentStore?.canViewCustomers,
  );
  const query = useQuery({
    queryKey: ['customers', contextTag, 'profile', contactId, 'addresses'],
    enabled,
    queryFn: ({ signal }) =>
      request<CustomerAddressResponse[]>(`/contacts/${contactId}/addresses`, { signal }),
    retry: false,
  });

  return { enabled, query, line, areaId };
}

function selectedAddressId(
  selected: CustomerAddressResponse | undefined,
  line: string | undefined,
  areaId: number | undefined,
) {
  if (selected?.addressLine === line && (selected?.area?.id ?? 0) === areaId) return selected?.id;
  return undefined;
}

export function OrderSavedAddresses({
  onChoose,
  selected,
}: {
  onChoose: (address: CustomerAddressResponse) => void;
  selected?: CustomerAddressResponse;
}) {
  const { enabled, query, line, areaId } = useOrderSavedAddresses();
  if (!enabled) return null;
  if (query.error)
    return (
      <p role="alert" className="text-sm text-danger">
        {query.error.message}
      </p>
    );
  const items = query.data;
  if (!items?.length) return null;
  return (
    <Select
      value={selectedAddressId(selected, line, areaId) ?? ''}
      onValueChange={(id) => {
        const address = items.find((item) => item.id === id);
        if (address) onChoose(address);
      }}
    >
      <SelectTrigger aria-label="Saved address">
        <SelectValue placeholder="Choose a saved address" />
      </SelectTrigger>
      <SelectContent>
        {items.map(({ id, label, isDefault }) => (
          <SelectItem key={id} value={id}>
            {label}
            {isDefault ? ' (default)' : ''}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
