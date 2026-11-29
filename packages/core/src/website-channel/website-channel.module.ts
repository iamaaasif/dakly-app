import { Module } from '@nestjs/common';

import { ClockModule } from '../platform/clock.module';
import { OutboxModule } from '../platform/outbox/outbox.module';
import { TeamModule } from '../team/team.module';
import { WebsiteChannelController } from './website-channel.controller';
import { WebsiteChannelRepository } from './website-channel.repository';
import { WebsiteChannelService } from './website-channel.service';

@Module({
  imports: [ClockModule, OutboxModule, TeamModule],
  controllers: [WebsiteChannelController],
  providers: [WebsiteChannelRepository, WebsiteChannelService],
  exports: [WebsiteChannelService],
})
export class WebsiteChannelModule {}
