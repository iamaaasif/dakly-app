import { Module } from '@nestjs/common';

import { UsersModule } from '../auth/users.module';
import { ClockModule } from '../platform/clock.module';
import { StoresModule } from '../stores/stores.module';
import { ContactFollowUpQueueController } from './contact-follow-up-queue.controller';
import { ContactFollowUpQueueRepository } from './contact-follow-up-queue.repository';
import { ContactFollowUpQueueService } from './contact-follow-up-queue.service';

@Module({
  imports: [ClockModule, StoresModule, UsersModule],
  controllers: [ContactFollowUpQueueController],
  providers: [ContactFollowUpQueueRepository, ContactFollowUpQueueService],
})
export class ContactFollowUpQueueModule {}
