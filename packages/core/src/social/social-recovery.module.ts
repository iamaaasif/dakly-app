import { Module } from '@nestjs/common';

import { ClockModule } from '../platform/clock.module';
import { OutboxModule } from '../platform/outbox/outbox.module';
import { SocialRecoveryService } from './social-recovery.service';
import { SocialRescheduleRepository } from './social-reschedule.repository';

@Module({
  imports: [ClockModule, OutboxModule],
  providers: [SocialRecoveryService, SocialRescheduleRepository],
  exports: [SocialRecoveryService],
})
export class SocialRecoveryModule {}
