import {
  companyReportBillingRoles,
  type CompanyReport,
  type HistoricalCompanyReport,
} from '@dakly/contracts/company-reports';
import { formatCount, formatMoney } from '@dakly/contracts/money';
import type { StaffIdentity } from '@dakly/contracts/staff-auth';
import { Card } from '@dakly/ui/card';

import { formatDate, formatMonth } from '../../lib/format-date';

export function CompanyReportSummary({
  report,
  role,
}: {
  report: CompanyReport | HistoricalCompanyReport;
  role: StaffIdentity['role'];
}) {
  const showBilling = companyReportBillingRoles.includes(role);
  const current = 'asOf' in report ? report : undefined;
  return (
    <div className="space-y-6">
      <section className="space-y-4" aria-labelledby="company-report-month">
        <div className="space-y-1">
          <h2 id="company-report-month" className="text-lg font-semibold">
            {formatMonth(report.month)}
          </h2>
          <p className="text-muted text-sm">
            {current ? (
              <>
                Month to date through{' '}
                <time dateTime={current.asOf}>{formatDate(current.asOf)}</time>
              </>
            ) : (
              'Closed month (Asia/Dhaka)'
            )}
          </p>
        </div>
        <dl className="grid gap-3 sm:grid-cols-2">
          <ReportFigure label="New shop sign-ups" value={formatCount(report.signUps)} />
          {showBilling && report.newPayingShops !== undefined && (
            <ReportFigure label="New paying shops" value={formatCount(report.newPayingShops)} />
          )}
        </dl>
      </section>
      {showBilling && current && <CurrentSubscriptions report={current} />}
    </div>
  );
}

function CurrentSubscriptions({ report }: { report: CompanyReport }) {
  const { payingShops, activeTrials, mrrPoisha } = report;
  return (
    <section className="space-y-4" aria-labelledby="company-report-current">
      <h2 id="company-report-current" className="text-lg font-semibold">
        Current subscriptions
      </h2>
      <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {payingShops !== undefined && (
          <ReportFigure label="Paying shops" value={formatCount(payingShops)} />
        )}
        {activeTrials !== undefined && (
          <ReportFigure label="Active trials" value={formatCount(activeTrials)} />
        )}
        {mrrPoisha !== undefined && (
          <ReportFigure
            label="Current monthly recurring revenue"
            value={mrrPoisha === null ? 'Unavailable' : formatMoney(mrrPoisha)}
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
