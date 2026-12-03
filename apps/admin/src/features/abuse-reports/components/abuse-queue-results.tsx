import type { AbuseReportResponse } from '@dakly/contracts/abuse-reports';
import { Button } from '@dakly/ui/button';
import { Skeleton } from '@dakly/ui/skeleton';

import { useAbuseReports } from '../api/list-abuse-reports';
import { AbuseReportCard } from './abuse-report-card';

type AbuseQueueResultsProps = {
  query: string;
  laterPage: boolean;
  onPageChange: (cursor: string | null) => void;
  onResolve: (report: AbuseReportResponse) => void;
};

export function AbuseQueueResults({
  query,
  laterPage,
  onPageChange,
  onResolve,
}: AbuseQueueResultsProps) {
  const reports = useAbuseReports(query);
  const firstPage = laterPage ? (
    <Button variant="secondary" onClick={() => onPageChange(null)}>
      First page
    </Button>
  ) : null;
  if (reports.isPending) {
    return (
      <div role="status">
        <span className="sr-only">Loading abuse reports…</span>
        <Skeleton className="h-36 w-full" />
      </div>
    );
  }
  if (reports.error) {
    return (
      <div className="space-y-2">
        <p role="alert" className="text-danger">
          {reports.error.message}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="secondary"
            loading={reports.isFetching}
            onClick={() => reports.refetch()}
          >
            Retry reports
          </Button>
          {firstPage}
        </div>
      </div>
    );
  }
  const { items, nextCursor } = reports.data;
  return (
    <>
      {items.length ? (
        <ul className="space-y-3">
          {items.map((report) => (
            <li key={report.id}>
              <AbuseReportCard report={report} onResolve={() => onResolve(report)} />
            </li>
          ))}
        </ul>
      ) : (
        <p>No reports match these filters.</p>
      )}
      <div className="flex flex-wrap gap-2 empty:hidden">
        {firstPage}
        {nextCursor ? <Button onClick={() => onPageChange(nextCursor)}>Next page</Button> : null}
      </div>
    </>
  );
}
