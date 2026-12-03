import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';

import { AuditModule } from '../audit/audit.module';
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
import { BillingPaymentStartService } from './billing-payment-start.service';
import { CustomerPaymentQuotesController } from './customer-payment-quotes.controller';
import { CustomerPaymentQuotesService } from './customer-payment-quotes.service';
import { ProcessPaymentCallbackJob } from './jobs/process-payment-callback.job';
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

@Module({
  imports: [
    AuditModule,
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
    OrderPaymentLinksController,
    NagadShopCredentialsController,
  ],
  providers: [
    { provide: PAYMENT_DRIVERS, useFactory: () => buildPaymentDrivers(loadEnv()) },
    PaymentCallbacksRepository,
    PaymentCallbacksService,
    CustomerPaymentQuotesService,
    OrderPaymentLinksService,
    NagadShopCredentialsService,
    { provide: NAGAD_SHOP_WEB_ORIGIN, useFactory: () => loadEnv().WEB_ORIGINS[0] },
    BillingPaymentStartService,
    PaymentsRepository,
    PaymentsService,
    RefundsRepository,
    RefundsService,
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
