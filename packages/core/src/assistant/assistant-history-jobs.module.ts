import { Module } from '@nestjs/common';

import { StoresModule } from '../stores/stores.module';
import { AssistantHistoryRetentionService } from './assistant-history-retention.service';
import { AssistantModule } from './assistant.module';
import { PurgeAssistantHistoryJob } from './jobs/purge-assistant-history.job';

@Module({
  imports: [AssistantModule, StoresModule],
  providers: [AssistantHistoryRetentionService, PurgeAssistantHistoryJob],
})
export class AssistantHistoryJobsModule {}
