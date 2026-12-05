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
  const reports = new CompanyReportsService({ companyReport }, { now: () => now });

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
