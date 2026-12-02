import { Module } from '@nestjs/common';

import { AuditModule } from '../audit/audit.module';
import { UsersModule } from '../auth/users.module';
import { BillingModule } from '../billing/billing.module';
import { DeliveryModule } from '../delivery/delivery.module';
import { ClockModule } from '../platform/clock.module';
import { FileStorageModule } from '../platform/file-storage/file-storage.module';
import { OutboxModule } from '../platform/outbox/outbox.module';
import { SessionsModule } from '../sessions/sessions.module';
import { TeamModule } from '../team/team.module';
import { MaintenanceStoresRepository } from './maintenance-stores.repository';
import { PlansController } from './plans.controller';
import { StoreClosureController } from './store-closure.controller';
import { StoreClosureRepository } from './store-closure.repository';
import { StoreClosureService } from './store-closure.service';
import { StorePurgeRepository } from './store-purge.repository';
import { StorePurgeService } from './store-purge.service';
import { StoreSettingsController } from './store-settings.controller';
import { StoresController } from './stores.controller';
import { StoresRepository } from './stores.repository';
import { StoresService } from './stores.service';

@Module({
  imports: [
    UsersModule,
    AuditModule,
    BillingModule,
    SessionsModule,
    TeamModule,
    ClockModule,
    OutboxModule,
    DeliveryModule,
    FileStorageModule,
  ],
  controllers: [StoresController, PlansController, StoreSettingsController, StoreClosureController],
  providers: [
    StoresService,
    StoresRepository,
    MaintenanceStoresRepository,
    StoreClosureService,
    StoreClosureRepository,
    StorePurgeService,
    StorePurgeRepository,
  ],
  exports: [StoresService, StoreClosureService, StorePurgeService],
})
export class StoresModule {}
