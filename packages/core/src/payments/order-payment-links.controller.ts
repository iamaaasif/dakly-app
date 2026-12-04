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
  type CreateOrderPaymentLink,
  type OrderPaymentLink,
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
