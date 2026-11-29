import { Module } from '@nestjs/common';

import { FileStorageModule } from '../../platform/file-storage/file-storage.module';
import { AiModule } from '../ai.module';
import { KnowledgeSearchModule } from '../knowledge-search.module';
import { IndexKnowledgeJob } from './jobs/index-knowledge.job';
import { KnowledgeIndexService } from './knowledge-index.service';
import { KnowledgeRepository } from './knowledge.repository';
import { WebPageFetcher } from './web-page/web-page-fetcher';

@Module({
  imports: [AiModule, FileStorageModule, KnowledgeSearchModule],
  providers: [KnowledgeRepository, KnowledgeIndexService, IndexKnowledgeJob, WebPageFetcher],
  exports: [KnowledgeSearchModule],
})
export class KnowledgeIndexModule {}
