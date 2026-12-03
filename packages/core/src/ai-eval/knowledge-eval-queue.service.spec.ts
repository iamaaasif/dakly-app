import type { Queue } from 'bullmq';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { MINUTE_MS } from '../platform/time';
import { KnowledgeEvalQueueService } from './knowledge-eval-queue.service';

const evalStore = '0198f2b0-0000-7000-8000-000000000001';
const otherStore = '0198f2b0-0000-7000-8000-000000000002';
const indexedAt = '2026-12-03T08:00:30Z';
const env = vi.hoisted(() => ({
  AI_EVAL_STORE_ID: undefined as string | undefined,
  AI_DAILY_STORE_COST_CEILING_MICRO_USD: undefined as number | undefined,
}));
vi.mock('../platform/config/env', () => ({ loadEnv: () => env }));

describe('KnowledgeEvalQueueService', () => {
  const add = vi.fn();
  const service = new KnowledgeEvalQueueService({ add } as unknown as Queue, {
    now: () => new Date('2026-12-03T08:01:00Z'),
  });

  beforeEach(() => {
    env.AI_EVAL_STORE_ID = evalStore;
    env.AI_DAILY_STORE_COST_CEILING_MICRO_USD = 100_000;
    add.mockClear();
  });

  it('schedules equal-minute changes under the same retained job id', async () => {
    await service.schedule(evalStore, indexedAt);
    await service.schedule(evalStore, '2026-12-03T08:00:45Z');

    expect(add).toHaveBeenCalledTimes(2);
    expect(add.mock.calls[0]).toEqual(add.mock.calls[1]);
    expect(add).toHaveBeenCalledWith(
      'rerun-golden-eval',
      { storeId: evalStore },
      expect.objectContaining({ delay: MINUTE_MS }),
    );
  });

  it('does not schedule an eval for another shop', async () => {
    await service.schedule(otherStore, indexedAt);
    expect(add).not.toHaveBeenCalled();
  });

  it('does not schedule an eval without a spend cap', async () => {
    env.AI_DAILY_STORE_COST_CEILING_MICRO_USD = undefined;
    await service.schedule(evalStore, indexedAt);
    expect(add).not.toHaveBeenCalled();
  });
});
