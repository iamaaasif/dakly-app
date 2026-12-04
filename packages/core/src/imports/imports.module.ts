import { Module } from '@nestjs/common';

import { ConsentsModule } from '../consents/consents.module';
import { ContactsModule } from '../contacts/contacts.module';
import { OrdersModule } from '../orders/orders.module';
import { CacheModule } from '../platform/cache/cache.module';
import { ClockModule } from '../platform/clock.module';
import { FileStorageModule } from '../platform/file-storage/file-storage.module';
import { UploadSafetyModule } from '../platform/file-storage/upload-safety.module';
import { OutboxModule } from '../platform/outbox/outbox.module';
import { ProductsModule } from '../products/products.module';
import { TeamModule } from '../team/team.module';
import { ImportsController } from './imports.controller';
import { ImportsRepository } from './imports.repository';
import { ImportsService } from './imports.service';
import { PosImportsController } from './pos-imports.controller';
import { PosImportsRepository } from './pos-imports.repository';
import { PosImportsService } from './pos-imports.service';
import { ProductImportsController } from './product-imports.controller';
import { ProductImportsRepository } from './product-imports.repository';
import { ProductImportsService } from './product-imports.service';
import { UndoCustomerImport } from './undo-customer-import';

@Module({
  imports: [
    CacheModule,
    ClockModule,
    ContactsModule,
    ConsentsModule,
    OutboxModule,
    FileStorageModule,
    UploadSafetyModule,
    OrdersModule,
    ProductsModule,
    TeamModule,
  ],
  controllers: [ImportsController, PosImportsController, ProductImportsController],
  providers: [
    ImportsRepository,
    ImportsService,
    PosImportsRepository,
    PosImportsService,
    ProductImportsRepository,
    ProductImportsService,
    UndoCustomerImport,
  ],
  exports: [ImportsService, PosImportsService, ProductImportsService],
})
export class ImportsModule {}
