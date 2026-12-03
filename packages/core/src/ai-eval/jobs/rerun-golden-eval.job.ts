import { Inject } from '@nestjs/common';
import { z } from 'zod';

import { HandlesJob, type JobHandler } from '../../platform/queue/job-handler';
import { QUEUES } from '../../platform/queue/queues';
import { GoldenEvalService } from '../golden-eval.service';

export const RERUN_GOLDEN_EVAL = 'rerun-golden-eval';
const payload = z.strictObject({ storeId: z.uuid() });

@HandlesJob({ queue: QUEUES.bulk, name: RERUN_GOLDEN_EVAL })
export class RerunGoldenEvalJob implements JobHandler {
  constructor(@Inject(GoldenEvalService) private readonly evals: GoldenEvalService) {}

  async handle(data: unknown): Promise<void> {
    const { storeId } = payload.parse(data);
    await this.evals.runAfterKnowledgeChange(storeId);
  }
}
