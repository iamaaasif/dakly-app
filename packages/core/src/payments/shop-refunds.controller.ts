import { Body, Controller, Param, ParseUUIDPipe, Post, Req } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';

import { recordShopRefundSchema, type RecordShopRefund } from '@dakly/contracts/payments';
import type { StoreAccess } from '@dakly/contracts/team';

import { RequirePermission } from '../platform/tenancy/access.decorators';
import { CurrentAccess } from '../platform/tenancy/current-access.decorator';
import { CurrentStore } from '../platform/tenancy/current-store.decorator';
import { CurrentUser } from '../platform/tenancy/current-user.decorator';
import { ZodValidationPipe } from '../platform/validation/zod-validation.pipe';
import { ShopRefundsService } from './shop-refunds.service';

@Controller('orders/:orderId/payment-links/:intentId/refunds')
export class ShopRefundsController {
  constructor(private readonly refunds: ShopRefundsService) {}

  @Post()
  @RequirePermission('orders.edit')
  record(
    @CurrentStore() storeId: string,
    @CurrentUser() userId: string,
    @CurrentAccess() access: StoreAccess,
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Param('intentId', ParseUUIDPipe) paymentIntentId: string,
    @Body(new ZodValidationPipe(recordShopRefundSchema)) input: RecordShopRefund,
    @Req() request: FastifyRequest,
  ) {
    return this.refunds.recordFromMerchantPanel(storeId, {
      orderId,
      paymentIntentId,
      userId,
      access,
      input,
      ip: request.ip,
    });
  }
}
