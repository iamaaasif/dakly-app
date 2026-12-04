import type { ProviderHealthRow } from './ops-reports';
import type { dataRequestKinds } from './platform';

export type CompanyMetrics = {
  signUps: number;
  newPayingShops: number;
  mrrPoisha: number | null;
};

export type AssignedAdminRequest = {
  id: string;
  kind: (typeof dataRequestKinds)[number];
  dueAt: string;
};

export type AdminHomeResponse = Pick<CompanyMetrics, 'signUps'> &
  Partial<Omit<CompanyMetrics, 'signUps'>> & {
    day: string;
    failedRenewals?: number;
    openReconciliationItems?: number;
    openAbuseReports?: number;
    providerHealth?: ProviderHealthRow[];
    aiSpend?: { totalMicroUsd: number; budgetMicroUsd: number | null };
    assignedRequests?: AssignedAdminRequest[];
  };
