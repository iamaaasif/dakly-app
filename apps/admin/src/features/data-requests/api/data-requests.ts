import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import type { AdminDataRequestsResponse } from '@dakly/contracts/data-requests';

import { adminApi } from '@/lib/api-client';

export type RequestStep = 'claim' | 'complete' | 'reject';

const requestsKey = (status: string) => ['admin-data-requests', status] as const;

export const useDataRequests = (status: string | undefined) =>
  useQuery({
    queryKey: requestsKey(status ?? 'active'),
    queryFn: () =>
      adminApi<AdminDataRequestsResponse>(`data-requests${status ? `?status=${status}` : ''}`),
  });

export function useRequestStep(requestId: string, step: RequestStep) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: object) => adminApi<void>(`data-requests/${requestId}/${step}`, input),
    onSuccess: () => client.invalidateQueries({ queryKey: ['admin-data-requests'] }),
  });
}
