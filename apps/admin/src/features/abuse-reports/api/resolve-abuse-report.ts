import { useMutation, useQueryClient } from '@tanstack/react-query';

import type { AbuseReportResponse, ResolveAbuseReportInput } from '@dakly/contracts/abuse-reports';
import { ApiError } from '@dakly/ui/api-client';

import { abuseReportsKey } from './list-abuse-reports';
import { adminApi } from '@/lib/api-client';
import { switchesKey } from '@/lib/kill-switches';
import { shopsKeys } from '@/lib/shops-keys';

export function useResolveAbuseReport(storeId: string, reportId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: ResolveAbuseReportInput) =>
      adminApi<AbuseReportResponse>(`stores/${storeId}/abuse-reports/${reportId}/resolve`, input),
    onSettled(_result, error, input) {
      if (error && !isClosedReport(error)) return;
      void client.invalidateQueries({ queryKey: abuseReportsKey });
      void client.invalidateQueries({ queryKey: shopsKeys.lists });
      void client.invalidateQueries({ queryKey: shopsKeys.detail(storeId) });
      if (input.action === 'pause_sending')
        void client.invalidateQueries({ queryKey: switchesKey });
    },
  });
}

export function isClosedReport(error: Error | null) {
  return error instanceof ApiError && error.code === 'ABUSE_REPORT_ALREADY_RESOLVED';
}
