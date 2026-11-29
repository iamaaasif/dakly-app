import { Module } from '@nestjs/common';

import { NotificationsModule } from '../notifications/notifications.module';
import { SessionsModule } from '../sessions/sessions.module';
import { TeamModule } from '../team/team.module';
import { RealtimeGateway } from './realtime.gateway';

@Module({
  imports: [NotificationsModule, SessionsModule, TeamModule],
  providers: [RealtimeGateway],
})
export class RealtimeModule {}
