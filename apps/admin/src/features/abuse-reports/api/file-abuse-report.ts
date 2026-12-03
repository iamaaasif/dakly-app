import { useMutation, useQueryClient } from '@tanstack/react-query';

import type { AbuseReportResponse, FileAbuseReportInput } from '@dakly/contracts/abuse-reports';

import { abuseReportsKey } from './list-abuse-reports';
import { adminApi } from '@/lib/api-client';
import { shopsKeys } from '@/lib/shops-keys';

export function useFileAbuseReport(storeId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: FileAbuseReportInput) =>
      adminApi<AbuseReportResponse>(`stores/${storeId}/abuse-reports`, input),
    onSuccess() {
      void client.invalidateQueries({ queryKey: abuseReportsKey });
      void client.invalidateQueries({ queryKey: shopsKeys.lists });
      void client.invalidateQueries({ queryKey: shopsKeys.detail(storeId) });
    },
  });
}
