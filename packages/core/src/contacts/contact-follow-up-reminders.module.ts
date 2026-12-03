import { Module } from '@nestjs/common';

import { NotificationsModule } from '../notifications/notifications.module';
import { ClockModule } from '../platform/clock.module';
import { StoresModule } from '../stores/stores.module';
import { ContactFollowUpRemindersRepository } from './contact-follow-up-reminders.repository';
import { ContactFollowUpRemindersService } from './contact-follow-up-reminders.service';

@Module({
  imports: [ClockModule, NotificationsModule, StoresModule],
  providers: [ContactFollowUpRemindersRepository, ContactFollowUpRemindersService],
  exports: [ContactFollowUpRemindersService],
})
export class ContactFollowUpRemindersModule {}
