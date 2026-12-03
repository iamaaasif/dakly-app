import { Module } from '@nestjs/common';

import { ClockModule } from '../../platform/clock.module';
import { FileStorageModule } from '../../platform/file-storage/file-storage.module';
import { UploadSafetyModule } from '../../platform/file-storage/upload-safety.module';
import { OutboxModule } from '../../platform/outbox/outbox.module';
import { AiModule } from '../ai.module';
import { KnowledgeSearchModule } from '../knowledge-search.module';
import { IndexKnowledgeJob } from './jobs/index-knowledge.job';
import { KnowledgeIndexService } from './knowledge-index.service';
import { KnowledgeRepository } from './knowledge.repository';
import { WebPageFetcher } from './web-page/web-page-fetcher';

@Module({
  imports: [
    AiModule,
    FileStorageModule,
    KnowledgeSearchModule,
    UploadSafetyModule,
    OutboxModule,
    ClockModule,
  ],
  providers: [KnowledgeRepository, KnowledgeIndexService, IndexKnowledgeJob, WebPageFetcher],
  exports: [KnowledgeSearchModule],
})
export class KnowledgeIndexModule {}
