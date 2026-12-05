import { queryOptions, useQuery, useQueryClient } from '@tanstack/react-query';

import type { OrderListQuery, OrderListResponse } from '@dakly/contracts/orders';

import type { OrdersNavigationQuery } from '../orders-url';
import { ordersKey } from '@/lib/order-entry/orders-key';
import { useSessionContext } from '@/lib/session-context';
import { type StoreRequest, useStoreRequest } from '@/lib/store-request';

export function ordersSearch({
  labelOrderIds,
  ...query
}: Partial<OrdersNavigationQuery> & { selected?: string }) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query))
    if (value !== undefined) params.set(key, String(value));
  if (labelOrderIds?.length) params.set('labelOrderIds', labelOrderIds.join(','));
  return params.toString();
}

// Part of the key, so a page of another tab is never shown while this tab loads.
function listedTab({ stage, paymentStatus, alert }: OrderListQuery) {
  return [stage, paymentStatus, alert].join('|');
}

export function ordersListQuery(
  request: StoreRequest,
  contextTag: string | undefined,
  query: OrderListQuery,
) {
  return queryOptions({
    queryKey: [...ordersKey, contextTag, listedTab(query), query],
    queryFn: ({ signal }) =>
      request<OrderListResponse>(`/orders?${ordersSearch(query)}`, { signal }),
  });
}

export function useOrders(query: OrderListQuery) {
  const { request, contextTag } = useStoreRequest();
  const { data } = useSessionContext();
  return useQuery({
    ...ordersListQuery(request, contextTag, query),
    enabled: Boolean(contextTag && data?.currentStore?.canViewOrders),
    // Keep rows while paging or searching within the same shop and tab.
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[1] === contextTag && previousQuery?.queryKey[2] === listedTab(query)
        ? previous
        : undefined,
  });
}

// Pointing at a tab loads its first page, so opening it is instant.
export function usePrefetchOrders() {
  const { request, contextTag } = useStoreRequest();
  const client = useQueryClient();
  return (query: OrderListQuery) => {
    if (!contextTag) return;
    void client.prefetchQuery({
      ...ordersListQuery(request, contextTag, query),
      staleTime: 30_000,
    });
  };
}
