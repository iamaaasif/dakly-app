import type { CompanyMetrics } from './admin-home';
import type { StaffIdentity } from './staff-auth';

export const companyReportBillingRoles: StaffIdentity['role'][] = [
  'super_admin',
  'finance',
  'ops',
  'analyst',
];

export type CompanyReport = Pick<CompanyMetrics, 'signUps'> &
  Partial<Omit<CompanyMetrics, 'signUps'>> & {
    month: string;
    asOf: string;
  };
