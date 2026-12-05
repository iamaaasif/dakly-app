import type { MeasuredCompanyMonth } from '@dakly/contracts/company-reports';
import { formatCount, formatMoney } from '@dakly/contracts/money';

import { formatDate } from '../../lib/format-date';
import { formatPercent } from '../../lib/format-percent';
import { CompanyReportFigure } from './company-report-figure';

function CohortRate({ label, total, count }: { label: string; total?: number; count?: number }) {
  if (total === undefined || count === undefined)
    return <CompanyReportFigure label={label} value="Unavailable" />;
  if (total === 0)
    return (
      <CompanyReportFigure label={label} value="Unavailable" detail="No shops in this cohort" />
    );
  return (
    <CompanyReportFigure
      label={label}
      value={formatPercent(count / total)}
      detail={`${formatCount(count)} of ${formatCount(total)} shops`}
    />
  );
}

export function MeasuredCompanyMetrics({ measured }: { measured?: MeasuredCompanyMonth }) {
  if (!measured)
    return (
      <p className="text-sm text-text-muted">
        Month-end figures and cohort rates are unavailable for this month.
      </p>
    );
  const { monthEnd, churn, trialConversion, activation, coverageStartedAt } = measured;
  return (
    <>
      {monthEnd && (
        <section className="space-y-4" aria-labelledby="company-metric-month-close">
          <h2 id="company-metric-month-close" className="text-lg font-semibold">
            Subscriptions at month close
          </h2>
          <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <CompanyReportFigure label="Paying shops" value={formatCount(monthEnd.payingShops)} />
            <CompanyReportFigure label="Active trials" value={formatCount(monthEnd.activeTrials)} />
            <CompanyReportFigure
              label="Monthly recurring revenue"
              value={monthEnd.mrrPoisha === null ? 'Unavailable' : formatMoney(monthEnd.mrrPoisha)}
            />
          </dl>
        </section>
      )}
      <section className="space-y-4" aria-labelledby="company-metric-cohorts">
        <div className="space-y-1">
          <h2 id="company-metric-cohorts" className="text-lg font-semibold">
            Shop cohorts
          </h2>
          <p className="text-sm text-text-muted">
            Recording began{' '}
            <time dateTime={coverageStartedAt}>{formatDate(coverageStartedAt)}</time>. Full months
            appear after the observation window closes. Churn needs at least 20 paying shops at the
            start of the month.
          </p>
        </div>
        <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <CohortRate
            label="Monthly churn"
            total={churn?.startingPayingShops}
            count={churn?.churnedShops}
          />
          <CohortRate
            label="Trial conversion"
            total={trialConversion?.trialEnds}
            count={trialConversion?.trialConversions}
          />
          <CohortRate
            label="Shop activation"
            total={activation?.signUps}
            count={activation?.activatedShops}
          />
        </dl>
      </section>
    </>
  );
}
