import { Module } from '@nestjs/common';

import { MessagingModule } from '../messaging/messaging.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { SessionsModule } from '../sessions/sessions.module';
import { TeamModule } from '../team/team.module';
import { VisitorStreamModule } from '../visitor-stream/visitor-stream.module';
import { WebsiteChatModule } from '../website-chat/website-chat.module';
import { RealtimeLimits } from './realtime-limits';
import { RealtimePollController } from './realtime-poll.controller';
import { RealtimePollService } from './realtime-poll.service';
import { RealtimeGateway } from './realtime.gateway';
import { VisitorSocketService } from './visitor-socket.service';

@Module({
  imports: [
    MessagingModule,
    NotificationsModule,
    SessionsModule,
    TeamModule,
    VisitorStreamModule,
    WebsiteChatModule,
  ],
  controllers: [RealtimePollController],
  providers: [RealtimeGateway, RealtimeLimits, RealtimePollService, VisitorSocketService],
})
export class RealtimeModule {}
