import { Module } from '@nestjs/common';

import { StaffAlertsModule } from '../admin/staff-alerts.module';
import { AiModule } from '../ai/ai.module';
import { AiPracticeServiceModule } from '../ai-agent/ai-practice-service.module';
import { StoresModule } from '../stores/stores.module';
import { GoldenEvalService } from './golden-eval.service';
import { RunGoldenEvalJob } from './jobs/run-golden-eval.job';

@Module({
  imports: [AiPracticeServiceModule, StaffAlertsModule, AiModule, StoresModule],
  providers: [GoldenEvalService, RunGoldenEvalJob],
})
export class AiEvalModule {}
