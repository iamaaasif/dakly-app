import { Inject, Injectable } from '@nestjs/common';

import { companyReportBillingRoles, type CompanyReport } from '@dakly/contracts/company-reports';
import type { StaffIdentity } from '@dakly/contracts/staff-auth';

import { Clock } from '../platform/clock';
import { startOfDayIn } from '../platform/time';
import { AdminHomeRepository } from './admin-home.repository';

const DHAKA_TIME_ZONE = 'Asia/Dhaka';
const dhakaMonth = new Intl.DateTimeFormat('sv-SE', {
  timeZone: DHAKA_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
});

@Injectable()
export class CompanyReportsService {
  constructor(
    @Inject(AdminHomeRepository)
    private readonly repository: Pick<AdminHomeRepository, 'currentCompanyMetrics'>,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  async report(role: StaffIdentity['role']): Promise<CompanyReport> {
    const asOf = this.clock.now();
    const month = dhakaMonth.format(asOf);
    const from = startOfDayIn(DHAKA_TIME_ZONE, new Date(`${month}-01T12:00:00Z`));
    const billing = companyReportBillingRoles.includes(role);
    const { signUps, newPayingShops, mrrPoisha } = await this.repository.currentCompanyMetrics(
      from,
      asOf,
      billing,
    );
    return {
      month,
      asOf: asOf.toISOString(),
      signUps,
      ...(billing && { newPayingShops, mrrPoisha }),
    };
  }
}
