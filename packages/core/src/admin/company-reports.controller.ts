import { Controller, Get, Inject, Query, Req } from '@nestjs/common';

import {
  companyReportQuerySchema,
  type CompanyReport,
  type CompanyReportQuery,
  type HistoricalCompanyReport,
} from '@dakly/contracts/company-reports';

import { StaffAccess } from '../platform/tenancy/access.decorators';
import { ZodValidationPipe } from '../platform/validation/zod-validation.pipe';
import { CompanyReportsService } from './company-reports.service';
import type { StaffRequest } from './staff.guard';

@Controller('admin/company-reports')
export class CompanyReportsController {
  constructor(@Inject(CompanyReportsService) private readonly reports: CompanyReportsService) {}

  @Get()
  @StaffAccess()
  report(
    @Req() request: StaffRequest,
    @Query(new ZodValidationPipe(companyReportQuerySchema)) query: CompanyReportQuery,
  ): Promise<CompanyReport | HistoricalCompanyReport> {
    return this.reports.report(request.staff.role, query.month);
  }
}
