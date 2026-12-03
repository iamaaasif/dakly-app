import { Module } from '@nestjs/common';

import { SystemMessagesRepository } from './system-messages.repository';
import { SystemMessagesService } from './system-messages.service';

@Module({
  providers: [SystemMessagesRepository, SystemMessagesService],
  exports: [SystemMessagesService],
})
export class SystemMessagesModule {}
