import { Module } from '@nestjs/common';

import { AiModule } from '../ai/ai.module';
import { ContactsModule } from '../contacts/contacts.module';
import { DueBookModule } from '../due-book/due-book.module';
import { OrdersModule } from '../orders/orders.module';
import { CacheModule } from '../platform/cache/cache.module';
import { ClockModule } from '../platform/clock.module';
import { FileStorageModule } from '../platform/file-storage/file-storage.module';
import { UploadSafetyModule } from '../platform/file-storage/upload-safety.module';
import { OutboxModule } from '../platform/outbox/outbox.module';
import { UsageModule } from '../usage/usage.module';
import { KhataImportsService } from './khata-imports.service';
import { KhataScansController } from './khata-scans.controller';
import { KhataScansRepository } from './khata-scans.repository';
import { KhataScansService } from './khata-scans.service';

@Module({
  imports: [
    AiModule,
    CacheModule,
    ClockModule,
    ContactsModule,
    DueBookModule,
    FileStorageModule,
    UploadSafetyModule,
    OrdersModule,
    OutboxModule,
    UsageModule,
  ],
  controllers: [KhataScansController],
  providers: [KhataScansRepository, KhataScansService, KhataImportsService],
  exports: [KhataScansService],
})
export class KhataScansModule {}
