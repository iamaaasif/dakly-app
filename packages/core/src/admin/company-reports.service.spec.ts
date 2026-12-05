import { expect, it, vi } from 'vitest';

import { CompanyReportsService } from './company-reports.service';

it('opens a new reporting month at midnight in Dhaka', async () => {
  const now = new Date('2026-11-30T18:05:00.000Z');
  const companyReport = vi.fn().mockResolvedValue({
    signUps: 2,
    newPayingShops: 1,
    mrrPoisha: 120_000,
    payingShops: 8,
    activeTrials: 3,
  });
  const reports = new CompanyReportsService(
    { companyReport, historicalCompanyReport: vi.fn() },
    { now: () => now },
  );

  await expect(reports.report('finance')).resolves.toEqual({
    month: '2026-12',
    asOf: now.toISOString(),
    signUps: 2,
    newPayingShops: 1,
    mrrPoisha: 120_000,
    payingShops: 8,
    activeTrials: 3,
  });
  expect(companyReport).toHaveBeenLastCalledWith(new Date('2026-11-30T18:00:00.000Z'), now, true);

  await expect(reports.report('support')).resolves.toEqual({
    month: '2026-12',
    asOf: now.toISOString(),
    signUps: 2,
  });
  expect(companyReport).toHaveBeenLastCalledWith(new Date('2026-11-30T18:00:00.000Z'), now, false);
});

it('returns only closed-month measures across the Dhaka year boundary', async () => {
  const companyReport = vi.fn();
  const historicalCompanyReport = vi.fn().mockResolvedValue({ signUps: 7, newPayingShops: 4 });
  const reports = new CompanyReportsService(
    { companyReport, historicalCompanyReport },
    { now: () => new Date('2026-12-31T18:00:00Z') },
  );

  await expect(reports.report('finance', '2026-12')).resolves.toEqual({
    month: '2026-12',
    until: '2026-12-31T18:00:00.000Z',
    signUps: 7,
    newPayingShops: 4,
  });
  expect(historicalCompanyReport).toHaveBeenLastCalledWith(
    new Date('2026-11-30T18:00:00Z'),
    new Date('2026-12-31T18:00:00Z'),
    true,
    new Date('2026-12-31T18:00:00Z'),
  );
  await expect(reports.report('support', '2026-12')).resolves.toEqual({
    month: '2026-12',
    until: '2026-12-31T18:00:00.000Z',
    signUps: 7,
  });
  expect(companyReport).not.toHaveBeenCalled();
  await expect(reports.report('finance', '2027-02')).rejects.toMatchObject({
    code: 'VALIDATION_FAILED',
  });
});
