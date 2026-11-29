import { useQuery } from '@tanstack/react-query';

import type { InvoiceDetail, InvoiceListResponse } from '@dakly/contracts/billing';

import { useStoreRequest } from '@/lib/store-request';

export function useInvoices() {
  const { request, contextTag } = useStoreRequest();
  return useQuery({
    queryKey: ['billing', contextTag, 'invoices'] as const,
    queryFn: ({ signal }) => request<InvoiceListResponse>('/billing/invoices', { signal }),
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
