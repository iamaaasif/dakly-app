import { InjectQueue } from '@nestjs/bullmq';
import { Inject, Injectable } from '@nestjs/common';
import type { Queue } from 'bullmq';

import { Clock } from '../platform/clock';
import { loadEnv } from '../platform/config/env';
import { QUEUES } from '../platform/queue/queues';
import { DAY_MS, MINUTE_MS } from '../platform/time';
import { RERUN_GOLDEN_EVAL } from './jobs/rerun-golden-eval.job';

@Injectable()
export class KnowledgeEvalQueueService {
  constructor(
    @InjectQueue(QUEUES.bulk) private readonly queue: Queue,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  async schedule(storeId: string, indexedAt: string): Promise<void> {
    const env = loadEnv();
    if (storeId !== env.AI_EVAL_STORE_ID || !env.AI_DAILY_STORE_COST_CEILING_MICRO_USD) return;
    const minute = Math.floor(new Date(indexedAt).getTime() / MINUTE_MS);
    const runAfter = (minute + 2) * MINUTE_MS;
    await this.queue.add(
      RERUN_GOLDEN_EVAL,
      { storeId },
      {
        jobId: `knowledge-eval-${storeId}-${minute}`,
        delay: Math.max(0, runAfter - this.clock.now().getTime()),
        // Retain completed minutes for as long as the outbox retains published events.
        removeOnComplete: { age: (7 * DAY_MS) / 1000 },
        removeOnFail: 100,
      },
    );
  }
}
