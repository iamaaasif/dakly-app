import 'reflect-metadata';
import { randomUUID } from 'node:crypto';

import { Queue, QueueEvents, Worker } from 'bullmq';
import { expect, it, vi } from 'vitest';

import { toRedisConnection } from '../platform/queue/redis-connection';
import type { GoldenEvalService } from './golden-eval.service';
import { RerunGoldenEvalJob } from './jobs/rerun-golden-eval.job';
import { KnowledgeEvalQueueService } from './knowledge-eval-queue.service';

const evalStore = '0198f2b0-0000-7000-8000-000000000001';
const env = vi.hoisted(() => ({
  AI_EVAL_STORE_ID: '0198f2b0-0000-7000-8000-000000000001',
  AI_DAILY_STORE_COST_CEILING_MICRO_USD: 100_000,
}));
vi.mock('../platform/config/env', () => ({ loadEnv: () => env }));

it('runs one eval per indexed minute and ignores replayed completed minutes', async () => {
  const connection = toRedisConnection(process.env.REDIS_URL!);
  const name = 'bulk-knowledge-eval';
  const options = { connection, prefix: `knowledge-eval-int-${randomUUID()}` };
  const queue = new Queue(name, options);
  const events = new QueueEvents(name, options);
  const runAfterKnowledgeChange = vi.fn().mockResolvedValue(undefined);
  const handler = new RerunGoldenEvalJob({
    runAfterKnowledgeChange,
  } as unknown as GoldenEvalService);
  const worker = new Worker(name, (job) => handler.handle(job.data), options);
  const service = new KnowledgeEvalQueueService(queue, {
    now: () => new Date('2026-12-03T08:01:00Z'),
  });
  const indexes = ['2026-12-03T08:00:30Z', '2026-12-03T08:00:45Z'];

  try {
    await events.waitUntilReady();
    await Promise.all(indexes.map((indexedAt) => service.schedule(evalStore, indexedAt)));
    const delayed = await queue.getDelayed();
    expect(delayed).toHaveLength(1);
    await delayed[0]!.promote();
    await delayed[0]!.waitUntilFinished(events, 10_000);

    await Promise.all(indexes.map((indexedAt) => service.schedule(evalStore, indexedAt)));
    expect(await queue.getDelayed()).toHaveLength(0);
    expect(await queue.getCompleted()).toHaveLength(1);
    expect(runAfterKnowledgeChange).toHaveBeenCalledExactlyOnceWith(evalStore);
  } finally {
    await worker.close();
    await events.close();
    await queue.obliterate({ force: true });
    await queue.close();
  }
}, 20_000);
