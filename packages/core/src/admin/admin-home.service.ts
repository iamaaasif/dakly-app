import { Inject, Injectable } from '@nestjs/common';

import { abuseReportReviewRoles } from '@dakly/contracts/admin';
import type { AdminHomeResponse, CompanyMetrics } from '@dakly/contracts/admin-home';
import type { StaffIdentity } from '@dakly/contracts/staff-auth';

import { Clock } from '../platform/clock';
import { DAY_MS, startOfDayIn } from '../platform/time';
import { ProviderHealthService } from '../provider-health/provider-health.service';
import { AdminHomeRepository } from './admin-home.repository';
import {
  aiCostViewRoles,
  dataRequestRoles,
  killSwitchViewRoles,
  reconciliationViewRoles,
} from './support-roles';

export const AI_DAILY_PLATFORM_BUDGET = Symbol('AI_DAILY_PLATFORM_BUDGET');
const DHAKA_TIME_ZONE = 'Asia/Dhaka';
const dayLabel = new Intl.DateTimeFormat('sv-SE', { timeZone: DHAKA_TIME_ZONE });

@Injectable()
export class AdminHomeService {
  constructor(
    @Inject(AdminHomeRepository) private readonly repository: AdminHomeRepository,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(ProviderHealthService) private readonly providers: ProviderHealthService,
    @Inject(AI_DAILY_PLATFORM_BUDGET) private readonly budgetMicroUsd: number | null,
  ) {}

  currentCompanyMetrics(from: Date, asOf: Date): Promise<CompanyMetrics> {
    return this.repository.currentCompanyMetrics(from, asOf);
  }

  async dashboard({ id, role }: StaffIdentity): Promise<AdminHomeResponse> {
    const asOf = this.clock.now();
    const from = startOfDayIn(DHAKA_TIME_ZONE, asOf);
    const businessMetrics = aiCostViewRoles.includes(role);
    const [company, operations, providerHealth, assignedRequests] = await Promise.all([
      this.repository.currentCompanyMetrics(from, asOf, businessMetrics),
      this.repository.operations({
        from,
        asOf,
        unconfirmedBefore: new Date(asOf.getTime() - 3 * DAY_MS),
        renewals: businessMetrics,
        reconciliation: reconciliationViewRoles.includes(role),
        abuse: abuseReportReviewRoles.includes(role),
        aiCost: aiCostViewRoles.includes(role),
      }),
      killSwitchViewRoles.includes(role) ? this.providers.report() : undefined,
      dataRequestRoles.includes(role) ? this.repository.assignedRequests(id) : undefined,
    ]);

    return {
      day: dayLabel.format(asOf),
      signUps: company.signUps,
      ...(businessMetrics && {
        newPayingShops: company.newPayingShops,
        mrrPoisha: company.mrrPoisha,
      }),
      failedRenewals: operations.failedRenewals,
      openReconciliationItems: operations.openReconciliationItems,
      openAbuseReports: operations.openAbuseReports,
      providerHealth: providerHealth?.providers,
      aiSpend:
        operations.aiCostMicroUsd === undefined
          ? undefined
          : { totalMicroUsd: operations.aiCostMicroUsd, budgetMicroUsd: this.budgetMicroUsd },
      assignedRequests,
    };
  }
}
