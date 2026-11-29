import { Body, Controller, Get, Inject, Param, ParseUUIDPipe, Post, Req } from '@nestjs/common';

import {
  refundRequestSchema,
  type RefundablePaymentsResponse,
  type RefundRequest,
  type RefundResponse,
} from '@dakly/contracts/admin-refunds';

import { StaffAccess } from '../platform/tenancy/access.decorators';
import { ZodValidationPipe } from '../platform/validation/zod-validation.pipe';
import { AdminRefundService } from './refund.service';
import type { StaffRequest } from './staff.guard';
import { refundRoles } from './support-roles';

@Controller('admin/stores/:storeId/refunds')
@StaffAccess(true, refundRoles)
export class AdminRefundController {
  constructor(@Inject(AdminRefundService) private readonly refunds: AdminRefundService) {}

  @Get('payments')
  payments(
    @Req() request: StaffRequest,
    @Param('storeId', ParseUUIDPipe) storeId: string,
  ): Promise<RefundablePaymentsResponse> {
    return this.refunds.payments(request.staff, storeId);
  }

  @Post()
  refund(
    @Req() request: StaffRequest,
    @Param('storeId', ParseUUIDPipe) storeId: string,
    @Body(new ZodValidationPipe(refundRequestSchema)) input: RefundRequest,
  ): Promise<RefundResponse> {
    return this.refunds.refund(request.staff, storeId, input, request.ip);
  }
}
