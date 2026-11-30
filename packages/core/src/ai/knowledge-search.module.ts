import { Module } from '@nestjs/common';

import { AiModule } from './ai.module';
import { KnowledgeRepository } from './knowledge/knowledge.repository';
import { KnowledgeSearchService } from './knowledge-search.service';
import { UnansweredQuestionsModule } from './unanswered/unanswered-questions.module';

@Module({
  imports: [AiModule, UnansweredQuestionsModule],
  providers: [KnowledgeRepository, KnowledgeSearchService],
  exports: [KnowledgeSearchService],
})
export class KnowledgeSearchModule {}
