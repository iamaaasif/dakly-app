import { useInfiniteQuery, useQuery } from '@tanstack/react-query';

import type { InvoiceDetail, InvoiceListResponse } from '@dakly/contracts/billing';

import { useStoreRequest } from '@/lib/store-request';

export function useInvoices(limit = 20) {
  const { request, contextTag } = useStoreRequest();
  return useInfiniteQuery({
    queryKey: ['billing', contextTag, 'invoices', limit] as const,
    initialPageParam: '',
    queryFn: ({ signal, pageParam }) => {
      const query = new URLSearchParams({ limit: String(limit) });
      if (pageParam) query.set('cursor', pageParam);
      return request<InvoiceListResponse>(`/billing/invoices?${query}`, { signal });
    },
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    enabled: Boolean(contextTag),
    retry: false,
  });
}

export function useInvoice(invoiceId: string) {
  const { request, contextTag } = useStoreRequest();
  return useQuery({
    queryKey: ['billing', contextTag, 'invoice', invoiceId] as const,
    queryFn: ({ signal }) => request<InvoiceDetail>(`/billing/invoices/${invoiceId}`, { signal }),
    enabled: Boolean(contextTag),
    retry: false,
  });
}
