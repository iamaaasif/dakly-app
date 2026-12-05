'use client';

import { useQuery } from '@tanstack/react-query';

import type { CompanyReport, HistoricalCompanyReport } from '@dakly/contracts/company-reports';
import type { StaffIdentity } from '@dakly/contracts/staff-auth';
import { Button } from '@dakly/ui/button';
import { Skeleton } from '@dakly/ui/skeleton';

import { CompanyReportSummary } from './company-report-summary';
import { adminApi } from '@/lib/api-client';

export function CompanyReportsScreen({
  staffId,
  role,
  month,
}: {
  staffId: string;
  role: StaffIdentity['role'];
  month?: string;
}) {
  const report = useQuery({
    queryKey: ['company-reports', staffId, role, month],
    queryFn: () =>
      adminApi<CompanyReport | HistoricalCompanyReport>(
        month ? `company-reports?${new URLSearchParams({ month })}` : 'company-reports',
      ),
    retry: false,
  });
  if (report.isPending)
    return (
      <div role="status" aria-label="Loading company report">
        <Skeleton className="h-32 w-full" />
      </div>
    );
  if (report.isError)
    return (
      <div className="space-y-3">
        <p role="alert">The company report could not be loaded.</p>
        <Button variant="secondary" onClick={() => report.refetch()}>
          Retry report
        </Button>
      </div>
    );
  return <CompanyReportSummary report={report.data} role={role} />;
}
