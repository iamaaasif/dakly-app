import {
  Body,
  Controller,
  HttpCode,
  Get,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
} from '@nestjs/common';

import {
  adminDataRequestQuerySchema,
  completeDataRequestSchema,
  dataRequestReasonSchema,
  type AdminDataRequestQuery,
  type AdminDataRequestsResponse,
  type CompleteDataRequestInput,
  type DataRequestReasonInput,
} from '@dakly/contracts/data-requests';

import { StaffAccess } from '../platform/tenancy/access.decorators';
import { ZodValidationPipe } from '../platform/validation/zod-validation.pipe';
import { DataRequestAdminService } from './data-request-admin.service';
import type { StaffRequest } from './staff.guard';
import { dataRequestRoles } from './support-roles';

@Controller('admin/data-requests')
@StaffAccess(true, dataRequestRoles)
export class DataRequestAdminController {
  constructor(
    @Inject(DataRequestAdminService) private readonly requests: DataRequestAdminService,
  ) {}

  @Get()
  list(
    @Query(new ZodValidationPipe(adminDataRequestQuerySchema)) query: AdminDataRequestQuery,
  ): Promise<AdminDataRequestsResponse> {
    return this.requests.queue(query).then((requests) => ({ requests }));
  }

  @Post(':requestId/claim')
  @HttpCode(204)
  claim(
    @Req() request: StaffRequest,
    @Param('requestId', ParseUUIDPipe) requestId: string,
    @Body(new ZodValidationPipe(dataRequestReasonSchema)) input: DataRequestReasonInput,
  ): Promise<void> {
    return this.requests.claim({ staff: request.staff, requestId, ip: request.ip }, input);
  }

  @Post(':requestId/reject')
  @HttpCode(204)
  reject(
    @Req() request: StaffRequest,
    @Param('requestId', ParseUUIDPipe) requestId: string,
    @Body(new ZodValidationPipe(dataRequestReasonSchema)) input: DataRequestReasonInput,
  ): Promise<void> {
    return this.requests.reject({ staff: request.staff, requestId, ip: request.ip }, input);
  }

  @Post(':requestId/complete')
  @HttpCode(204)
  complete(
    @Req() request: StaffRequest,
    @Param('requestId', ParseUUIDPipe) requestId: string,
    @Body(new ZodValidationPipe(completeDataRequestSchema)) input: CompleteDataRequestInput,
  ): Promise<void> {
    return this.requests.complete({ staff: request.staff, requestId, ip: request.ip }, input);
  }
}
