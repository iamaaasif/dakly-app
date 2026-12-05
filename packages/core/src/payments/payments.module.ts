import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';

import { FakeBotCheckDriver } from '@dakly/providers/bot-check/fake-bot-check-driver';
import { TurnstileDriver } from '@dakly/providers/bot-check/turnstile-driver';

import { AuditModule } from '../audit/audit.module';
import { AuthModule } from '../auth/auth.module';
import { InvoicesModule } from '../invoices/invoices.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { OrdersModule } from '../orders/orders.module';
import { CacheModule } from '../platform/cache/cache.module';
import { ClockModule } from '../platform/clock.module';
import { loadEnv } from '../platform/config/env';
import { CryptoModule } from '../platform/crypto/crypto.module';
import { OutboxModule } from '../platform/outbox/outbox.module';
import { QUEUES } from '../platform/queue/queues';
import { toRedisConnection } from '../platform/queue/redis-connection';
import { TeamModule } from '../team/team.module';
import { BillingPaymentStartService } from './billing-payment-start.service';
import { CustomerNagadCheckoutController } from './customer-nagad-checkout.controller';
import {
  CUSTOMER_PAYMENT_BOT_CHECK,
  CUSTOMER_PAYMENT_LINK_BASE,
  CustomerNagadCheckoutService,
} from './customer-nagad-checkout.service';
import { CustomerPaymentQuotesController } from './customer-payment-quotes.controller';
import { CustomerPaymentQuotesService } from './customer-payment-quotes.service';
import { ProcessPaymentCallbackJob } from './jobs/process-payment-callback.job';
import { LegacyNagadRecheckService } from './legacy-nagad-recheck.service';
import { NagadShopCredentialsController } from './nagad-shop-credentials.controller';
import {
  NAGAD_SHOP_WEB_ORIGIN,
  NagadShopCredentialsService,
} from './nagad-shop-credentials.service';
import { OrderPaymentLinksController } from './order-payment-links.controller';
import { OrderPaymentLinksService } from './order-payment-links.service';
import { PaymentCallbackVerificationService } from './payment-callback-verification.service';
import { PaymentCallbacksController } from './payment-callbacks.controller';
import { PaymentCallbacksRepository } from './payment-callbacks.repository';
import { PaymentCallbacksService } from './payment-callbacks.service';
import { buildPaymentDrivers, PAYMENT_DRIVERS } from './payment-drivers';
import { PaymentsRepository } from './payments.repository';
import { PaymentsService } from './payments.service';
import { RefundsRepository } from './refunds.repository';
import { RefundsService } from './refunds.service';
import { ShopRefundsController } from './shop-refunds.controller';
import { ShopRefundsRepository } from './shop-refunds.repository';
import { ShopRefundsService } from './shop-refunds.service';

@Module({
  imports: [
    AuditModule,
    AuthModule,
    TeamModule,
    CacheModule,
    CryptoModule,
    ClockModule,
    InvoicesModule,
    NotificationsModule,
    OrdersModule,
    OutboxModule,
    BullModule.registerQueueAsync({
      name: QUEUES.inbound,
      useFactory: () => {
        const env = loadEnv();
        return { connection: toRedisConnection(env.REDIS_URL), prefix: env.QUEUE_PREFIX };
      },
    }),
  ],
  controllers: [
    PaymentCallbacksController,
    CustomerPaymentQuotesController,
    CustomerNagadCheckoutController,
    OrderPaymentLinksController,
    ShopRefundsController,
    NagadShopCredentialsController,
  ],
  providers: [
    { provide: PAYMENT_DRIVERS, useFactory: () => buildPaymentDrivers(loadEnv()) },
    PaymentCallbacksRepository,
    PaymentCallbacksService,
    CustomerPaymentQuotesService,
    CustomerNagadCheckoutService,
    { provide: CUSTOMER_PAYMENT_LINK_BASE, useFactory: () => loadEnv().SHORT_LINK_BASE_URL },
    { provide: CUSTOMER_PAYMENT_BOT_CHECK, useFactory: customerPaymentBotCheck },
    OrderPaymentLinksService,
    LegacyNagadRecheckService,
    NagadShopCredentialsService,
    { provide: NAGAD_SHOP_WEB_ORIGIN, useFactory: () => loadEnv().WEB_ORIGINS[0] },
    BillingPaymentStartService,
    PaymentsRepository,
    PaymentsService,
    RefundsRepository,
    RefundsService,
    ShopRefundsRepository,
    ShopRefundsService,
  ],
  exports: [
    BillingPaymentStartService,
    OrderPaymentLinksService,
    PaymentsRepository,
    PaymentsService,
    RefundsService,
    PaymentCallbacksRepository,
    PaymentCallbacksService,
    PAYMENT_DRIVERS,
  ],
})
export class PaymentsModule {}

@Module({
  imports: [ClockModule, CryptoModule, PaymentsModule],
  providers: [PaymentCallbackVerificationService, ProcessPaymentCallbackJob],
})
export class PaymentCallbackWorkerModule {}

function customerPaymentBotCheck() {
  const env = loadEnv();
  if (env.TURNSTILE_SITE_KEY && env.TURNSTILE_SECRET_KEY)
    return new TurnstileDriver(env.TURNSTILE_SITE_KEY, env.TURNSTILE_SECRET_KEY);
  return env.NODE_ENV === 'production' ? null : new FakeBotCheckDriver();
}
