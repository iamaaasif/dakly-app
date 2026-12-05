import { queryOptions, useQuery } from '@tanstack/react-query';

import type { DashboardQuery, DashboardResponse } from '@dakly/contracts/dashboard';

import { type StoreRequest, useStoreRequest } from '@/lib/store-request';

const dashboardKeys = { all: ['dashboard'] as const };

export function dashboardQuery(
  request: StoreRequest,
  contextTag: string | undefined,
  period: DashboardQuery['period'],
) {
  return queryOptions({
    queryKey: [...dashboardKeys.all, contextTag, period],
    // The period travels with the data so the screen can label a cached report with its own period,
    // not the one in the URL now.
    queryFn: async ({ signal }) => ({
      ...(await request<DashboardResponse>(`/dashboard?period=${period}`, { signal })),
      period,
    }),
  });
}

export function useDashboard(period: DashboardQuery['period'], hasStore: boolean) {
  const { request, contextTag } = useStoreRequest();
  return useQuery({
    ...dashboardQuery(request, contextTag, period),
    enabled: Boolean(contextTag && hasStore),
  });
}
