import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';

import { StaffAlertsModule } from '../admin/staff-alerts.module';
import { AiModule } from '../ai/ai.module';
import { AiPracticeServiceModule } from '../ai-agent/ai-practice-service.module';
import { ClockModule } from '../platform/clock.module';
import { QUEUES } from '../platform/queue/queues';
import { StoresModule } from '../stores/stores.module';
import { GoldenEvalService } from './golden-eval.service';
import { QueueKnowledgeEvalJob } from './jobs/queue-knowledge-eval.job';
import { RerunGoldenEvalJob } from './jobs/rerun-golden-eval.job';
import { RunGoldenEvalJob } from './jobs/run-golden-eval.job';
import { KnowledgeEvalQueueService } from './knowledge-eval-queue.service';

@Module({
  imports: [
    AiPracticeServiceModule,
    StaffAlertsModule,
    AiModule,
    StoresModule,
    ClockModule,
    BullModule.registerQueue({ name: QUEUES.bulk }),
  ],
  providers: [
    GoldenEvalService,
    KnowledgeEvalQueueService,
    QueueKnowledgeEvalJob,
    RerunGoldenEvalJob,
    RunGoldenEvalJob,
  ],
})
export class AiEvalModule {}
