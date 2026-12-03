import { Body, Controller, Get, HttpCode, Inject, Post, Query } from '@nestjs/common';

import {
  startSubscriptionPaymentSchema,
  subscriptionUpgradeQuoteSchema,
  type SubscriptionUpgradeQuote,
  type StartSubscriptionPayment,
  type SubscriptionPaymentCheckout,
} from '@dakly/contracts/payments';

import { RequirePermission } from '../platform/tenancy/access.decorators';
import { CurrentStore } from '../platform/tenancy/current-store.decorator';
import { CurrentUser } from '../platform/tenancy/current-user.decorator';
import { ZodValidationPipe } from '../platform/validation/zod-validation.pipe';
import { SubscriptionCheckoutService } from './subscription-checkout.service';

@Controller('billing')
export class SubscriptionCheckoutController {
  constructor(
    @Inject(SubscriptionCheckoutService) private readonly checkout: SubscriptionCheckoutService,
  ) {}

  @Get('subscription-payment/upgrade-quote')
  @RequirePermission('billing.edit')
  previewUpgrade(
    @CurrentStore() storeId: string,
    @Query(new ZodValidationPipe(subscriptionUpgradeQuoteSchema)) input: { planCode: string },
  ): Promise<SubscriptionUpgradeQuote> {
    return this.checkout.previewUpgrade(storeId, input.planCode);
  }

  @Post('subscription-payment')
  @HttpCode(200)
  @RequirePermission('billing.edit')
  start(
    @CurrentStore() storeId: string,
    @CurrentUser() userId: string,
    @Body(new ZodValidationPipe(startSubscriptionPaymentSchema)) input: StartSubscriptionPayment,
  ): Promise<SubscriptionPaymentCheckout> {
    return this.checkout.start(storeId, userId, input);
  }
}
