import Link from 'next/link';

import type { AbuseReportResponse } from '@dakly/contracts/abuse-reports';
import { Badge } from '@dakly/ui/badge';
import { Button } from '@dakly/ui/button';
import { Card } from '@dakly/ui/card';

import { reportCategories, reportSources, reportStatuses } from './report-labels';
import { formatDate } from '@/lib/format-date';

export function AbuseReportCard({
  report,
  onResolve,
}: {
  report: AbuseReportResponse;
  onResolve: () => void;
}) {
  return (
    <Card className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">{reportCategories[report.category]}</h2>
        <Badge variant={report.status === 'open' ? 'warning' : 'neutral'}>
          {reportStatuses[report.status]}
        </Badge>
      </div>
      <p className="text-sm text-text-muted">
        {reportSources[report.source]} ·{' '}
        <time dateTime={report.createdAt}>{formatDate(report.createdAt)}</time>
      </p>
      <p className="wrap-anywhere whitespace-pre-wrap">{report.description}</p>
      {report.resolution && report.resolvedAt ? (
        <div className="rounded-md bg-surface-muted p-3">
          <p className="text-sm font-medium">Resolution · {formatDate(report.resolvedAt)}</p>
          <p className="wrap-anywhere whitespace-pre-wrap">{report.resolution}</p>
        </div>
      ) : null}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link
          className="inline-flex min-h-10 min-w-0 items-center text-action underline"
          href={`/shops/${report.storeId}`}
        >
          <span className="wrap-anywhere">Shop {report.storeId}</span>
        </Link>
        {report.status === 'open' ? (
          <Button variant="secondary" onClick={onResolve}>
            Resolve report
          </Button>
        ) : null}
      </div>
    </Card>
  );
}
