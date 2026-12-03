import {
  Body,
  Controller,
  Get,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
} from '@nestjs/common';

import {
  settlementLineActionSchema,
  settlementManualMatchSchema,
  settlementPageSchema,
  settlementRecordRefundSchema,
  settlementRefundSchema,
  type MatchedSettlementResponse,
  type ReconciliationLine,
  type ReconciliationQueueResponse,
  type SettlementLineActionInput,
  type SettlementManualMatchInput,
  type SettlementPage,
  type SettlementRecordRefundInput,
  type SettlementRefundInput,
  type UnconfirmedSettlementResponse,
} from '@dakly/contracts/admin-reconciliation';
import type {
  RefundablePaymentsResponse,
  RefundResponse,
  StalledRefundsResponse,
} from '@dakly/contracts/admin-refunds';

import { RefundsService } from '../payments/refunds.service';
import { newId } from '../platform/database/new-id';
import { StaffAccess } from '../platform/tenancy/access.decorators';
import { ZodValidationPipe } from '../platform/validation/zod-validation.pipe';
import { ReconciliationService } from '../reconciliation/reconciliation.service';
import { AdminSettlementRefundService } from './settlement-refund.service';
import type { StaffRequest } from './staff.guard';
import { reconciliationEditRoles, reconciliationViewRoles, refundRoles } from './support-roles';

@Controller('admin/reconciliation')
export class ReconciliationController {
  constructor(
    @Inject(ReconciliationService) private readonly reconciliation: ReconciliationService,
    @Inject(AdminSettlementRefundService)
    private readonly settlementRefunds: AdminSettlementRefundService,
    @Inject(RefundsService) private readonly refunds: RefundsService,
  ) {}

  @Get()
  @StaffAccess(true, reconciliationViewRoles)
  list(): Promise<ReconciliationQueueResponse> {
    return this.reconciliation.queue().then((lines) => ({ lines }));
  }

  @Get('unconfirmed')
  @StaffAccess(true, reconciliationViewRoles)
  unconfirmed(
    @Query(new ZodValidationPipe(settlementPageSchema)) page: SettlementPage,
  ): Promise<UnconfirmedSettlementResponse> {
    return this.reconciliation.unconfirmed(page.after);
  }

  @Get('matched')
  @StaffAccess(true, refundRoles)
  matched(
    @Query(new ZodValidationPipe(settlementPageSchema)) page: SettlementPage,
  ): Promise<MatchedSettlementResponse> {
    return this.reconciliation.matched(page.after);
  }

  @Post('lines/:lineId/match')
  @StaffAccess(true, reconciliationEditRoles)
  match(
    @Req() request: StaffRequest,
    @Param('lineId', ParseUUIDPipe) lineId: string,
    @Body(new ZodValidationPipe(settlementManualMatchSchema)) change: SettlementManualMatchInput,
  ): Promise<ReconciliationLine> {
    return this.reconciliation.match({
      auditId: newId(),
      staffUserId: request.staff.id,
      lineId,
      change,
      ip: request.ip,
    });
  }

  @Get('lines/:lineId/refund')
  @StaffAccess(true, refundRoles)
  refundPayment(
    @Req() request: StaffRequest,
    @Param('lineId', ParseUUIDPipe) lineId: string,
  ): Promise<RefundablePaymentsResponse> {
    return this.settlementRefunds.payment(request.staff, lineId);
  }

  @Post('lines/:lineId/refund')
  @StaffAccess(true, refundRoles)
  refund(
    @Req() request: StaffRequest,
    @Param('lineId', ParseUUIDPipe) lineId: string,
    @Body(new ZodValidationPipe(settlementRefundSchema)) input: SettlementRefundInput,
  ): Promise<RefundResponse> {
    return this.settlementRefunds.submit(request.staff, lineId, input, request.ip);
  }

  @Post('lines/:lineId/refund/record')
  @StaffAccess(true, refundRoles)
  recordRefund(
    @Req() request: StaffRequest,
    @Param('lineId', ParseUUIDPipe) lineId: string,
    @Body(new ZodValidationPipe(settlementRecordRefundSchema)) input: SettlementRecordRefundInput,
  ): Promise<RefundResponse> {
    return this.settlementRefunds.submit(request.staff, lineId, input, request.ip);
  }

  // Refunds the gateway never answered, in every shop. Staff settle each one on the shop page.
  @Get('refunds')
  @StaffAccess(true, refundRoles)
  stalledRefunds(): Promise<StalledRefundsResponse> {
    return this.refunds.stalledAcrossShops().then((refunds) => ({ refunds }));
  }

  @Post('lines/:lineId')
  @StaffAccess(true, reconciliationEditRoles)
  close(
    @Req() request: StaffRequest,
    @Param('lineId', ParseUUIDPipe) lineId: string,
    @Body(new ZodValidationPipe(settlementLineActionSchema)) change: SettlementLineActionInput,
  ): Promise<ReconciliationLine> {
    return this.reconciliation.close({
      auditId: newId(),
      staffUserId: request.staff.id,
      lineId,
      change,
      ip: request.ip,
    });
  }
}
