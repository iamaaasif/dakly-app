import { Body, Controller, Get, Inject, Param, ParseUUIDPipe, Post, Req } from '@nestjs/common';

import {
  recordRefundRequestSchema,
  refundRequestSchema,
  resolveRefundRequestSchema,
  type PendingRefundsResponse,
  type RecordRefundRequest,
  type ResolveRefundRequest,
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

  @Get('pending')
  pending(
    @Req() request: StaffRequest,
    @Param('storeId', ParseUUIDPipe) storeId: string,
  ): Promise<PendingRefundsResponse> {
    return this.refunds.pending(request.staff, storeId);
  }

  @Post('record')
  record(
    @Req() request: StaffRequest,
    @Param('storeId', ParseUUIDPipe) storeId: string,
    @Body(new ZodValidationPipe(recordRefundRequestSchema)) input: RecordRefundRequest,
  ): Promise<RefundResponse> {
    return this.refunds.recordManually(request.staff, storeId, input, request.ip);
  }

  @Post(':refundId/resolve')
  resolve(
    @Req() request: StaffRequest,
    @Param('storeId', ParseUUIDPipe) storeId: string,
    @Param('refundId', ParseUUIDPipe) refundId: string,
    @Body(new ZodValidationPipe(resolveRefundRequestSchema)) input: ResolveRefundRequest,
  ): Promise<RefundResponse> {
    return this.refunds.resolve({
      staff: request.staff,
      storeId,
      refundId,
      input,
      ip: request.ip,
    });
  }
}
