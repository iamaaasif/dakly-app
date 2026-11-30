import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';

import { QUEUES } from '../platform/queue/queues';
import { AnswerSuggestionsModule } from './answer-suggestions.module';
import { DraftAnswerSuggestion } from './jobs/draft-answer-suggestion.job';
import { OpenAnswerSuggestion } from './jobs/open-answer-suggestion.job';

// The worker runs the jobs; the API serves the review list through AnswerSuggestionsModule.
@Module({
  imports: [BullModule.registerQueue({ name: QUEUES.aiReply }), AnswerSuggestionsModule],
  providers: [DraftAnswerSuggestion, OpenAnswerSuggestion],
})
export class AnswerSuggestionJobsModule {}
