import { Module } from '@nestjs/common';

import { AuditModule } from '../audit/audit.module';
import { ContactsModule } from '../contacts/contacts.module';
import { DeliveryModule } from '../delivery/delivery.module';
import { SystemMessagesModule } from '../messaging/system-messages.module';
import { CacheModule } from '../platform/cache/cache.module';
import { ClockModule } from '../platform/clock.module';
import { OutboxModule } from '../platform/outbox/outbox.module';
import { PriceOffersModule } from '../price-offers/price-offers.module';
import { ProductsModule } from '../products/products.module';
import { StoresModule } from '../stores/stores.module';
import { BuyerOrdersRepository } from './buyer-orders.repository';
import { BuyerOrdersService } from './buyer-orders.service';
import { ChatOrderTotalsRepository } from './chat-order-totals.repository';
import { ChatOrdersService } from './chat-orders.service';
import { KhataSalesRepository } from './khata-sales.repository';
import { KhataSalesService } from './khata-sales.service';
import { OrderAdvanceBreakdownRepository } from './order-advance-breakdown.repository';
import { OrderAdvancesService } from './order-advances.service';
import { OrderAttributionRepository } from './order-attribution.repository';
import { OrderAttributionService } from './order-attribution.service';
import { OrderBusyHoursRepository } from './order-busy-hours.repository';
import { OrderCatalogueController } from './order-catalogue.controller';
import { OrderConfirmationController } from './order-confirmation.controller';
import { OrderConfirmationRepository } from './order-confirmation.repository';
import { OrderConfirmationService } from './order-confirmation.service';
import { OrderEntryController } from './order-entry.controller';
import { OrderEntryRepository } from './order-entry.repository';
import { OrderEntryService } from './order-entry.service';
import { OrderExportController } from './order-export.controller';
import { OrderExportRepository } from './order-export.repository';
import { OrderExportService } from './order-export.service';
import { OrderInvoiceController } from './order-invoice.controller';
import { OrderInvoiceRepository } from './order-invoice.repository';
import { OrderInvoiceService } from './order-invoice.service';
import { BOT_CHECK_DRIVER, createBotCheckDriver } from './order-link-provider';
import { OrderLinkUrlController } from './order-link-url.controller';
import { OrderLinkController } from './order-link.controller';
import { OrderLinkService } from './order-link.service';
import { OrderProductArchiveController } from './order-product-archive.controller';
import { OrderProductChangesService } from './order-product-changes.service';
import { OrderReportingRepository } from './order-reporting.repository';
import { OrderReportingService } from './order-reporting.service';
import { OrderShippingLabelsController } from './order-shipping-labels.controller';
import { OrderShippingLabelsRepository } from './order-shipping-labels.repository';
import { OrderShippingLabelsService } from './order-shipping-labels.service';
import { OrderStageCountsRepository } from './order-stage-counts.repository';
import { OrderStageCountsService } from './order-stage-counts.service';
import { OrdersController } from './orders.controller';
import { OrdersRepository } from './orders.repository';
import { OrdersService } from './orders.service';
import { PosSalesRepository } from './pos-sales.repository';
import { PosSalesService } from './pos-sales.service';

@Module({
  imports: [
    AuditModule,
    CacheModule,
    ClockModule,
    ContactsModule,
    DeliveryModule,
    OutboxModule,
    PriceOffersModule,
    ProductsModule,
    StoresModule,
    SystemMessagesModule,
  ],
  controllers: [
    OrderExportController,
    OrdersController,
    OrderProductArchiveController,
    OrderCatalogueController,
    OrderEntryController,
    OrderInvoiceController,
    OrderShippingLabelsController,
    OrderConfirmationController,
    OrderLinkController,
    OrderLinkUrlController,
  ],
  providers: [
    BuyerOrdersRepository,
    BuyerOrdersService,
    ChatOrderTotalsRepository,
    ChatOrdersService,
    KhataSalesRepository,
    KhataSalesService,
    PosSalesRepository,
    PosSalesService,
    OrdersRepository,
    OrderExportRepository,
    OrderExportService,
    OrderStageCountsRepository,
    OrderStageCountsService,
    OrdersService,
    OrderEntryRepository,
    OrderEntryService,
    OrderInvoiceRepository,
    OrderInvoiceService,
    OrderShippingLabelsRepository,
    OrderShippingLabelsService,
    OrderAdvancesService,
    OrderAdvanceBreakdownRepository,
    OrderReportingRepository,
    OrderBusyHoursRepository,
    OrderReportingService,
    OrderAttributionRepository,
    OrderAttributionService,
    OrderConfirmationRepository,
    OrderConfirmationService,
    OrderLinkService,
    OrderProductChangesService,
    { provide: BOT_CHECK_DRIVER, useFactory: createBotCheckDriver },
  ],
  exports: [
    BuyerOrdersService,
    OrderAdvancesService,
    ChatOrdersService,
    KhataSalesService,
    PosSalesService,
    OrderStageCountsService,
    OrdersService,
    OrderReportingService,
    OrderAttributionService,
    OrderConfirmationService,
  ],
})
export class OrdersModule {}
