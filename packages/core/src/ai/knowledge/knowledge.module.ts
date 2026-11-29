import { Module } from '@nestjs/common';

import { ClockModule } from '../../platform/clock.module';
import { FileStorageModule } from '../../platform/file-storage/file-storage.module';
import { OutboxModule } from '../../platform/outbox/outbox.module';
import { AiModule } from '../ai.module';
import { KnowledgeAssistService } from './knowledge-assist.service';
import { KnowledgeController } from './knowledge.controller';
import { KnowledgeRepository } from './knowledge.repository';
import { KnowledgeService } from './knowledge.service';

@Module({
  imports: [AiModule, ClockModule, FileStorageModule, OutboxModule],
  controllers: [KnowledgeController],
  providers: [KnowledgeRepository, KnowledgeService, KnowledgeAssistService],
  exports: [KnowledgeService],
})
export class KnowledgeModule {}
