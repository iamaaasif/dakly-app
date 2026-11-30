import { Module } from '@nestjs/common';

import { AiModule } from '../ai/ai.module';
import { TaughtAnswersModule } from '../ai/taught-answers.module';
import { AuditModule } from '../audit/audit.module';
import { InboxModule } from '../messaging/inbox.module';
import { ClockModule } from '../platform/clock.module';
import { AnswerSuggestionsController } from './answer-suggestions.controller';
import { AnswerSuggestionsRepository } from './answer-suggestions.repository';
import { AnswerSuggestionsService } from './answer-suggestions.service';

@Module({
  imports: [AiModule, AuditModule, ClockModule, InboxModule, TaughtAnswersModule],
  providers: [AnswerSuggestionsRepository, AnswerSuggestionsService],
  controllers: [AnswerSuggestionsController],
  exports: [AnswerSuggestionsService],
})
export class AnswerSuggestionsModule {}
