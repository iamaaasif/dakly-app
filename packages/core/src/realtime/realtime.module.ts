import { Module } from '@nestjs/common';

import { NotificationsModule } from '../notifications/notifications.module';
import { SessionsModule } from '../sessions/sessions.module';
import { TeamModule } from '../team/team.module';
import { RealtimeLimits } from './realtime-limits';
import { RealtimePollController } from './realtime-poll.controller';
import { RealtimePollService } from './realtime-poll.service';
import { RealtimeGateway } from './realtime.gateway';

@Module({
  imports: [NotificationsModule, SessionsModule, TeamModule],
  controllers: [RealtimePollController],
  providers: [RealtimeGateway, RealtimeLimits, RealtimePollService],
})
export class RealtimeModule {}
