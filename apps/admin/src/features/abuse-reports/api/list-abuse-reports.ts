import { useQuery } from '@tanstack/react-query';

import type { AbuseReportListResponse } from '@dakly/contracts/abuse-reports';

import { adminApi } from '@/lib/api-client';

export const abuseReportsKey = ['abuse-reports'] as const;

export function useAbuseReports(query: string) {
  return useQuery({
    queryKey: [...abuseReportsKey, query],
    queryFn: () => adminApi<AbuseReportListResponse>(`abuse-reports?${query}`),
  });
}
