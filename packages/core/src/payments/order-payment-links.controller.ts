import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';

import {
  createOrderPaymentLinkSchema,
  reconcileLegacyOrderAdvanceSchema,
  type CreateOrderPaymentLink,
  type LegacyOrderReconciliation,
  type OrderPaymentLink,
  type ReconcileLegacyOrderAdvance,
} from '@dakly/contracts/payments';
import type { StoreAccess } from '@dakly/contracts/team';

import { RequirePermission } from '../platform/tenancy/access.decorators';
import { CurrentAccess } from '../platform/tenancy/current-access.decorator';
import { CurrentStore } from '../platform/tenancy/current-store.decorator';
import { CurrentUser } from '../platform/tenancy/current-user.decorator';
import { ZodValidationPipe } from '../platform/validation/zod-validation.pipe';
import { TeamService } from '../team/team.service';
import { OrderPaymentLinksService } from './order-payment-links.service';

@Controller('orders/:orderId/payment-links')
export class OrderPaymentLinksController {
  constructor(
    @Inject(OrderPaymentLinksService) private readonly links: OrderPaymentLinksService,
    @Inject(TeamService) private readonly team: TeamService,
  ) {}

  @Post()
  @RequirePermission('orders.edit')
  create(
    @CurrentStore() storeId: string,
    @CurrentUser() userId: string,
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Body(new ZodValidationPipe(createOrderPaymentLinkSchema)) input: CreateOrderPaymentLink,
  ): Promise<OrderPaymentLink> {
    return this.links.create(storeId, orderId, input, userId);
  }

  @Get()
  @RequirePermission('orders.view')
  async list(
    @CurrentStore() storeId: string,
    @CurrentAccess() access: StoreAccess,
    @Param('orderId', ParseUUIDPipe) orderId: string,
  ): Promise<OrderPaymentLink[]> {
    const links = await this.links.list(storeId, orderId);
    if (this.team.canRecordShopRefund(access)) return links;
    return links.map((link) => ({ ...link, gatewayTransactionId: null, refundablePoisha: 0 }));
  }

  @Get('legacy-reconciliation')
  @RequirePermission('orders.edit')
  legacyReconciliation(
    @CurrentStore() storeId: string,
    @CurrentUser() userId: string,
    @Param('orderId', ParseUUIDPipe) orderId: string,
  ): Promise<LegacyOrderReconciliation> {
    return this.links.legacyReconciliation(storeId, orderId, userId);
  }

  @Post('legacy-reconciliation')
  @RequirePermission('orders.edit')
  @HttpCode(200)
  reconcileLegacyAdvance(
    @CurrentStore() storeId: string,
    @CurrentUser() userId: string,
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Body(new ZodValidationPipe(reconcileLegacyOrderAdvanceSchema))
    input: ReconcileLegacyOrderAdvance,
  ): Promise<LegacyOrderReconciliation> {
    return this.links.reconcileLegacyAdvance(storeId, orderId, userId, input);
  }

  @Post('legacy-reconciliation/recheck')
  @RequirePermission('orders.edit')
  @HttpCode(200)
  recheckLegacyAdvance(
    @CurrentStore() storeId: string,
    @CurrentUser() userId: string,
    @Param('orderId', ParseUUIDPipe) orderId: string,
  ) {
    return this.links.recheckLegacyAdvance(storeId, orderId, userId);
  }

  @Post(':intentId/void')
  @RequirePermission('orders.edit')
  @HttpCode(204)
  void(
    @CurrentStore() storeId: string,
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Param('intentId', ParseUUIDPipe) intentId: string,
  ): Promise<void> {
    return this.links.void(storeId, orderId, intentId);
  }
}
