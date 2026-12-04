import { Controller, Get, Inject, Req } from '@nestjs/common';

import type { CompanyReport } from '@dakly/contracts/company-reports';

import { StaffAccess } from '../platform/tenancy/access.decorators';
import { CompanyReportsService } from './company-reports.service';
import type { StaffRequest } from './staff.guard';

@Controller('admin/company-reports')
export class CompanyReportsController {
  constructor(@Inject(CompanyReportsService) private readonly reports: CompanyReportsService) {}

  @Get()
  @StaffAccess()
  report(@Req() request: StaffRequest): Promise<CompanyReport> {
    return this.reports.report(request.staff.role);
  }
}
