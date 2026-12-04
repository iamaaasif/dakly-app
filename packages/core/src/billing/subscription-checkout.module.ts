import { Module } from '@nestjs/common';

import { PaymentsModule } from '../payments/payments.module';
import { ClockModule } from '../platform/clock.module';
import { loadEnv } from '../platform/config/env';
import { StoresModule } from '../stores/stores.module';
import { BillingModule } from './billing.module';
import { SubscriptionCheckoutController } from './subscription-checkout.controller';
import {
  SUBSCRIPTION_CHECKOUT_ORIGIN,
  SubscriptionCheckoutService,
} from './subscription-checkout.service';

@Module({
  imports: [BillingModule, ClockModule, PaymentsModule, StoresModule],
  controllers: [SubscriptionCheckoutController],
  providers: [
    SubscriptionCheckoutService,
    { provide: SUBSCRIPTION_CHECKOUT_ORIGIN, useFactory: () => loadEnv().WEB_ORIGINS[0] },
  ],
})
export class SubscriptionCheckoutModule {}
