import { Module } from '@nestjs/common';

import { BillingModule } from '../billing/billing.module';
import { ClockModule } from '../platform/clock.module';
import { AnnouncementsController } from './announcements.controller';
import { AnnouncementsRepository } from './announcements.repository';
import { AnnouncementsService } from './announcements.service';

@Module({
  imports: [BillingModule, ClockModule],
  controllers: [AnnouncementsController],
  providers: [AnnouncementsRepository, AnnouncementsService],
})
export class AnnouncementsModule {}
