import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';

import { CompanyReportSummary } from './company-report-summary';

const report = { month: '2026-12', asOf: '2026-12-03T10:00:00.000Z', signUps: 12 };

it.each(['support', 'trust_safety'] as const)(
  'keeps billing figures out of the %s report even with a full cached response',
  (role) => {
    const basic = renderToStaticMarkup(
      <CompanyReportSummary
        report={{
          ...report,
          newPayingShops: 1,
          mrrPoisha: 120_000,
          payingShops: 8,
          activeTrials: 3,
        }}
        role={role}
      />,
    );
    expect(basic).toContain('December 2026');
    expect(basic).toContain('New shop sign-ups');
    expect(basic).not.toContain('New paying shops');
    expect(basic).not.toContain('recurring revenue');
    expect(basic).not.toContain('Paying shops');
    expect(basic).not.toContain('Active trials');
  },
);

it.each(['super_admin', 'finance', 'ops', 'analyst'] as const)(
  'shows zero billing figures to %s',
  (role) => {
    const full = renderToStaticMarkup(
      <CompanyReportSummary
        report={{ ...report, newPayingShops: 0, mrrPoisha: 0, payingShops: 0, activeTrials: 0 }}
        role={role}
      />,
    );
    expect(full).toContain('New paying shops');
    expect(full).toContain('Paying shops');
    expect(full).toContain('Active trials');
    expect(full).toContain('>0</dd>');
    expect(full).toContain('৳0');
  },
);

it('shows when the underlying recurring revenue is unavailable', () => {
  const incomplete = renderToStaticMarkup(
    <CompanyReportSummary
      report={{ ...report, newPayingShops: 0, mrrPoisha: null }}
      role="finance"
    />,
  );
  expect(incomplete).toContain('Current monthly recurring revenue');
  expect(incomplete).toContain('Unavailable');
});

it('describes the closed month and renders only the figures collected for it', () => {
  const historical = renderToStaticMarkup(
    <CompanyReportSummary
      report={{
        month: '2026-11',
        until: '2026-11-30T18:00:00.000Z',
        signUps: 12,
        newPayingShops: 4,
      }}
      role="finance"
    />,
  );
  expect(historical).toContain('November 2026');
  expect(historical).toContain('Closed month (Asia/Dhaka)');
  expect(historical).toContain('New shop sign-ups');
  expect(historical).toContain('New paying shops');
  expect(historical).not.toContain('Current subscriptions');
});

it('shows recorded month-end figures and mature cohort rates only to billing roles', () => {
  const measured = {
    month: '2027-01',
    until: '2027-01-31T18:00:00Z',
    signUps: 12,
    newPayingShops: 3,
    measured: {
      coverageStartedAt: '2026-12-20T18:00:00Z',
      monthEnd: { payingShops: 20, activeTrials: 4, mrrPoisha: 120_000 },
      churn: { startingPayingShops: 20, churnedShops: 2 },
      trialConversion: { trialEnds: 4, trialConversions: 1 },
      activation: { signUps: 12, activatedShops: 6 },
    },
  };
  const finance = renderToStaticMarkup(<CompanyReportSummary report={measured} role="finance" />);
  expect(finance).toContain('Subscriptions at month close');
  expect(finance).toContain('৳1,200');
  expect(finance).toContain('>10%</dd>');
  expect(finance).toContain('>25%</dd>');
  expect(finance).toContain('>50%</dd>');
  const support = renderToStaticMarkup(<CompanyReportSummary report={measured} role="support" />);
  expect(support).not.toContain('Subscriptions at month close');
  expect(support).not.toContain('Monthly churn');
});
