import { companyReportBillingRoles, type CompanyReport } from '@dakly/contracts/company-reports';
import { formatCount, formatMoney } from '@dakly/contracts/money';
import type { StaffIdentity } from '@dakly/contracts/staff-auth';
import { Card } from '@dakly/ui/card';

import { formatDate, formatMonth } from '../../lib/format-date';

export function CompanyReportSummary({
  report,
  role,
}: {
  report: CompanyReport;
  role: StaffIdentity['role'];
}) {
  const showBilling = companyReportBillingRoles.includes(role);
  return (
    <section className="space-y-4" aria-labelledby="company-report-month">
      <div className="space-y-1">
        <h2 id="company-report-month" className="text-lg font-semibold">
          {formatMonth(report.month)}
        </h2>
        <p className="text-muted text-sm">
          Month to date through <time dateTime={report.asOf}>{formatDate(report.asOf)}</time>
        </p>
      </div>
      <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <ReportFigure label="New shop sign-ups" value={formatCount(report.signUps)} />
        {!showBilling || report.newPayingShops === undefined ? null : (
          <ReportFigure label="New paying shops" value={formatCount(report.newPayingShops)} />
        )}
        {!showBilling || report.mrrPoisha === undefined ? null : (
          <ReportFigure
            label="Current monthly recurring revenue"
            value={report.mrrPoisha === null ? 'Unavailable' : formatMoney(report.mrrPoisha)}
          />
        )}
      </dl>
    </section>
  );
}

function ReportFigure({ label, value }: { label: string; value: string }) {
  return (
    <Card className="space-y-1 p-4">
      <dt className="text-muted text-sm">{label}</dt>
      <dd className="text-2xl font-semibold tabular-nums">{value}</dd>
    </Card>
  );
}
