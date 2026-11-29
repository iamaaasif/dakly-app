import { Module } from '@nestjs/common';

import { AuditModule } from '../audit/audit.module';
import { ContactsModule } from '../contacts/contacts.module';
import { ClockModule } from '../platform/clock.module';
import { TeamModule } from '../team/team.module';
import { DataRequestsController } from './data-requests.controller';
import { DataRequestsRepository } from './data-requests.repository';
import { DataRequestsService } from './data-requests.service';

@Module({
  imports: [AuditModule, ClockModule, ContactsModule, TeamModule],
  controllers: [DataRequestsController],
  providers: [DataRequestsService, DataRequestsRepository],
  exports: [DataRequestsService],
})
export class DataRequestsModule {}
