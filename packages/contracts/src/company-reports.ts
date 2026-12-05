import { z } from 'zod';

import type { CompanyMetrics } from './admin-home';
import type { StaffIdentity } from './staff-auth';

export const companyReportBillingRoles: StaffIdentity['role'][] = [
  'super_admin',
  'finance',
  'ops',
  'analyst',
];

export type CompanyReportMetrics = CompanyMetrics & {
  payingShops: number;
  activeTrials: number;
};

export type CompanyReport = Pick<CompanyReportMetrics, 'signUps'> &
  Partial<Omit<CompanyReportMetrics, 'signUps'>> & {
    month: string;
    asOf: string;
  };

export const companyReportMonthSchema = z.string().regex(/^[1-9][0-9]{3}-(0[1-9]|1[0-2])$/);
export const companyReportQuerySchema = z.strictObject({
  month: companyReportMonthSchema.optional(),
});
export type CompanyReportQuery = z.infer<typeof companyReportQuerySchema>;

export type HistoricalCompanyReport = Pick<
  CompanyReport,
  'month' | 'signUps' | 'newPayingShops'
> & {
  until: string;
  measured?: MeasuredCompanyMonth;
};

export type MeasuredCompanyMonth = {
  coverageStartedAt: string;
  monthEnd: Pick<CompanyReportMetrics, 'payingShops' | 'activeTrials' | 'mrrPoisha'> | null;
  churn: { churnedShops: number; startingPayingShops: number } | null;
  trialConversion: { trialEnds: number; trialConversions: number } | null;
  activation: { signUps: number; activatedShops: number } | null;
};
