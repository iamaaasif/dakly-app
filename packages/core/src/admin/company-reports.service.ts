import { Inject, Injectable } from '@nestjs/common';

import {
  companyReportBillingRoles,
  type CompanyReport,
  type HistoricalCompanyReport,
} from '@dakly/contracts/company-reports';
import type { StaffIdentity } from '@dakly/contracts/staff-auth';

import { Clock } from '../platform/clock';
import { AppError, PLATFORM_ERRORS } from '../platform/errors/app-error';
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
    private readonly repository: Pick<
      AdminHomeRepository,
      'companyReport' | 'historicalCompanyReport'
    >,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  async report(
    role: StaffIdentity['role'],
    requestedMonth?: string,
  ): Promise<CompanyReport | HistoricalCompanyReport> {
    const asOf = this.clock.now();
    const month = dhakaMonth.format(asOf);
    const billing = companyReportBillingRoles.includes(role);
    if (requestedMonth && requestedMonth > month) {
      throw new AppError('VALIDATION_FAILED', PLATFORM_ERRORS.VALIDATION_FAILED, [
        { path: 'month', message: 'Choose the current month or an earlier month' },
      ]);
    }
    if (requestedMonth && requestedMonth < month)
      return this.historical(requestedMonth, billing, asOf);

    const from = startOfDayIn(DHAKA_TIME_ZONE, new Date(`${month}-01T12:00:00Z`));
    const { signUps, ...billingMetrics } = await this.repository.companyReport(from, asOf, billing);
    return {
      month,
      asOf: asOf.toISOString(),
      signUps,
      ...(billing && billingMetrics),
    };
  }

  private async historical(
    month: string,
    billing: boolean,
    now: Date,
  ): Promise<HistoricalCompanyReport> {
    const firstDay = new Date(`${month}-01T12:00:00Z`);
    const from = startOfDayIn(DHAKA_TIME_ZONE, firstDay);
    firstDay.setUTCMonth(firstDay.getUTCMonth() + 1);
    const until = startOfDayIn(DHAKA_TIME_ZONE, firstDay);
    const { signUps, newPayingShops, measured } = await this.repository.historicalCompanyReport(
      from,
      until,
      billing,
      now,
    );
    return {
      month,
      until: until.toISOString(),
      signUps,
      ...(billing && { newPayingShops, ...(measured && { measured }) }),
    };
  }
}
