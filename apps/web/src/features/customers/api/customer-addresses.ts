import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import type {
  CreateCustomerAddressInput,
  CustomerAddressResponse,
  UpdateCustomerAddressInput,
} from '@dakly/contracts/customer-addresses';

import { customersKeys } from './customers-keys';
import { useStoreRequest } from '@/lib/store-request';

export function useCustomerAddresses(contactId: string) {
  const { request, contextTag } = useStoreRequest();
  return useQuery({
    queryKey: customersKeys.profile(contextTag, contactId, 'addresses'),
    queryFn: ({ signal }) =>
      request<CustomerAddressResponse[]>(`/contacts/${contactId}/addresses`, { signal }),
    enabled: Boolean(contextTag),
  });
}

// A change to one address can move the default, so the list is read again after every change.
function useAddressMutation<Input>(
  contactId: string,
  send: (request: ReturnType<typeof useStoreRequest>['request'], input: Input) => Promise<unknown>,
) {
  const { request, contextTag } = useStoreRequest();
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: Input) => send(request, input),
    onSuccess: () =>
      client.invalidateQueries({
        queryKey: customersKeys.profile(contextTag, contactId, 'addresses'),
      }),
  });
}

export const useAddCustomerAddress = (contactId: string) =>
  useAddressMutation<CreateCustomerAddressInput>(contactId, (request, body) =>
    request(`/contacts/${contactId}/addresses`, { body }),
  );

export const useChangeCustomerAddress = (contactId: string) =>
  useAddressMutation<{ addressId: string; change: UpdateCustomerAddressInput }>(
    contactId,
    (request, { addressId, change }) =>
      request(`/contacts/${contactId}/addresses/${addressId}`, { method: 'PATCH', body: change }),
  );

export const useRemoveCustomerAddress = (contactId: string) =>
  useAddressMutation<string>(contactId, (request, addressId) =>
    request(`/contacts/${contactId}/addresses/${addressId}`, { method: 'DELETE' }),
  );
