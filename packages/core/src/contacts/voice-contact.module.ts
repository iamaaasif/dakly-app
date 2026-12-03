import { Module } from '@nestjs/common';

import { AiModule } from '../ai/ai.module';
import { UsageModule } from '../usage/usage.module';
import { VoiceContactController } from './voice-contact.controller';
import { VoiceContactService } from './voice-contact.service';

@Module({
  imports: [AiModule, UsageModule],
  controllers: [VoiceContactController],
  providers: [VoiceContactService],
})
export class VoiceContactModule {}
