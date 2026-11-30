import { Module } from '@nestjs/common';

import { ClockModule } from '../../platform/clock.module';
import { KnowledgeModule } from '../knowledge/knowledge.module';
import { UnansweredQuestionsController } from './unanswered-questions.controller';
import { UnansweredQuestionsRepository } from './unanswered-questions.repository';
import { UnansweredQuestionsService } from './unanswered-questions.service';

@Module({
  imports: [ClockModule, KnowledgeModule],
  controllers: [UnansweredQuestionsController],
  providers: [UnansweredQuestionsRepository, UnansweredQuestionsService],
  exports: [UnansweredQuestionsService],
})
export class UnansweredQuestionsModule {}
