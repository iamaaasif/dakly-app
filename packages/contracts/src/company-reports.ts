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
