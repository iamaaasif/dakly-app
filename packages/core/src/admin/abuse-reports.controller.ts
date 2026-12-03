import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
} from '@nestjs/common';

import {
  abuseReportListQuerySchema,
  fileAbuseReportSchema,
  resolveAbuseReportSchema,
  type AbuseReportListQuery,
  type AbuseReportListResponse,
  type AbuseReportResponse,
  type FileAbuseReportInput,
  type ResolveAbuseReportInput,
} from '@dakly/contracts/abuse-reports';
import { abuseReportFilingRoles, abuseReportReviewRoles } from '@dakly/contracts/admin';

import { StaffAccess } from '../platform/tenancy/access.decorators';
import { ZodValidationPipe } from '../platform/validation/zod-validation.pipe';
import { AbuseReportsService } from './abuse-reports.service';
import type { StaffRequest } from './staff.guard';

@Controller('admin')
export class AbuseReportsController {
  constructor(@Inject(AbuseReportsService) private readonly reports: AbuseReportsService) {}

  @Get('abuse-reports')
  @StaffAccess(true, abuseReportReviewRoles)
  list(
    @Query(new ZodValidationPipe(abuseReportListQuerySchema)) query: AbuseReportListQuery,
  ): Promise<AbuseReportListResponse> {
    return this.reports.list(query);
  }

  @Post('stores/:storeId/abuse-reports')
  @StaffAccess(true, abuseReportFilingRoles)
  file(
    @Req() { staff, ip }: StaffRequest,
    @Param('storeId', ParseUUIDPipe) storeId: string,
    @Body(new ZodValidationPipe(fileAbuseReportSchema)) input: FileAbuseReportInput,
  ): Promise<AbuseReportResponse> {
    return this.reports.file({ storeId, staff, ip }, input);
  }

  @Post('stores/:storeId/abuse-reports/:reportId/resolve')
  @StaffAccess(true, abuseReportReviewRoles)
  @HttpCode(200)
  resolve(
    @Req() { staff, ip }: StaffRequest,
    @Param('storeId', ParseUUIDPipe) storeId: string,
    @Param('reportId', ParseUUIDPipe) reportId: string,
    @Body(new ZodValidationPipe(resolveAbuseReportSchema)) input: ResolveAbuseReportInput,
  ): Promise<AbuseReportResponse> {
    return this.reports.resolve({ storeId, staff, ip }, reportId, input);
  }
}
