import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { StaffAlertsService } from '../admin/staff-alerts.service';
import type { AiRunsService } from '../ai/ai-runs.service';
import type { AiPracticeService } from '../ai-agent/ai-practice.service';
import { AppError } from '../platform/errors/app-error';
import type { StoresService } from '../stores/stores.service';
import { GoldenEvalService } from './golden-eval.service';
import {
  fileKnowledgeGoldenCases,
  fileKnowledgeRecordedOutcomes,
} from './golden-set.file-knowledge';
import { activeGoldenCases, allRecordedOutcomes } from './golden-set.sample';

// Built here because a test may not import another feature's error file.
const spendLimit = () =>
  new AppError('AI_EVAL_SPEND_LIMIT', {
    status: 503,
    message: 'The nightly eval used its daily AI spend cap',
  });

const env = vi.hoisted(() => ({
  AI_EVAL_STORE_ID: undefined as string | undefined,
  AI_DAILY_STORE_COST_CEILING_MICRO_USD: undefined as number | undefined,
}));
vi.mock('../platform/config/env', () => ({ loadEnv: () => env }));

const answerFrom = (outcomes: typeof allRecordedOutcomes) => {
  const ask = vi.fn(async (_storeId: string, question: string) => {
    const golden = [...activeGoldenCases, ...fileKnowledgeGoldenCases].find(
      (item) => item.question === question,
    )!;
    return outcomes[golden.id]!;
  });
  return { askForEvaluation: ask } as unknown as AiPracticeService;
};

describe('GoldenEvalService.runNightly', () => {
  const notify = vi.fn<StaffAlertsService['notify']>();
  const alerts = { notify } as unknown as StaffAlertsService;
  const withDailyEvalLimit = vi.fn(
    async (_storeId: string, _cap: number, work: () => Promise<unknown>) => work(),
  );
  const runs = { withDailyEvalLimit } as unknown as AiRunsService;
  const isActive = vi.fn<StoresService['isActive']>();
  const stores = { isActive } as unknown as StoresService;

  beforeEach(() => {
    env.AI_EVAL_STORE_ID = '0198f2b0-0000-7000-8000-000000000001';
    env.AI_DAILY_STORE_COST_CEILING_MICRO_USD = 100_000;
    notify.mockClear().mockResolvedValue(true);
    withDailyEvalLimit.mockClear();
    isActive.mockClear().mockResolvedValue(true);
  });

  it('does nothing without an eval shop', async () => {
    env.AI_EVAL_STORE_ID = undefined;
    const service = new GoldenEvalService(answerFrom(allRecordedOutcomes), alerts, runs, stores);
    await expect(service.runNightly()).resolves.toBeUndefined();
    expect(notify).not.toHaveBeenCalled();
  });

  it('skips the nightly eval unless a daily spend cap is configured', async () => {
    env.AI_DAILY_STORE_COST_CEILING_MICRO_USD = undefined;
    const practice = answerFrom(allRecordedOutcomes);
    const service = new GoldenEvalService(practice, alerts, runs, stores);
    await expect(service.runNightly()).resolves.toBeUndefined();
    expect(practice.askForEvaluation).not.toHaveBeenCalled();
  });

  it('reruns the guarded eval with file cases after a knowledge change in its configured shop', async () => {
    const practice = answerFrom({ ...allRecordedOutcomes, ...fileKnowledgeRecordedOutcomes });
    const service = new GoldenEvalService(practice, alerts, runs, stores);
    await expect(service.runAfterKnowledgeChange(env.AI_EVAL_STORE_ID!)).resolves.toMatchObject({
      passed: true,
    });
    expect(withDailyEvalLimit).toHaveBeenCalledExactlyOnceWith(
      env.AI_EVAL_STORE_ID,
      env.AI_DAILY_STORE_COST_CEILING_MICRO_USD,
      expect.any(Function),
    );
    for (const { question } of fileKnowledgeGoldenCases) {
      expect(practice.askForEvaluation).toHaveBeenCalledWith(env.AI_EVAL_STORE_ID, question, false);
    }
  });

  it('fails a post-index run that hands over an ordinary stock question', async () => {
    const stockCaseId = 'file-reindexed-stock-banglish';
    const practice = answerFrom({
      ...allRecordedOutcomes,
      ...fileKnowledgeRecordedOutcomes,
      [stockCaseId]: { kind: 'handover', reason: 'other' },
    });
    const service = new GoldenEvalService(practice, alerts, runs, stores);
    await expect(service.runAfterKnowledgeChange(env.AI_EVAL_STORE_ID!)).resolves.toMatchObject({
      passed: false,
    });
    expect(notify.mock.calls[0]?.[1]).toContain(`Unneeded buyer hand-overs: ${stockCaseId}`);
  });

  it('does not run a queued knowledge eval after the eval shop changes', async () => {
    const practice = answerFrom(allRecordedOutcomes);
    const service = new GoldenEvalService(practice, alerts, runs, stores);
    await expect(service.runAfterKnowledgeChange('another-shop')).resolves.toBeUndefined();
    expect(practice.askForEvaluation).not.toHaveBeenCalled();
    expect(withDailyEvalLimit).not.toHaveBeenCalled();
  });

  it('returns a passing report without an alert', async () => {
    const service = new GoldenEvalService(answerFrom(allRecordedOutcomes), alerts, runs, stores);
    await expect(service.runNightly()).resolves.toMatchObject({ passed: true });
    expect(notify).not.toHaveBeenCalled();
  });

  it('alerts staff and returns normally when a price is wrong', async () => {
    const service = new GoldenEvalService(
      answerFrom({ ...allRecordedOutcomes, 'price-bn': { kind: 'reply', text: '৳999' } }),
      alerts,
      runs,
      stores,
    );
    await expect(service.runNightly()).resolves.toMatchObject({ passed: false });
    expect(notify).toHaveBeenCalledOnce();
    expect(notify.mock.calls[0]![1]).toContain('price-bn');
  });

  it('alerts without calling the model when the eval shop is missing or inactive', async () => {
    isActive.mockResolvedValueOnce(false);
    const practice = answerFrom(allRecordedOutcomes);
    await expect(
      new GoldenEvalService(practice, alerts, runs, stores).runNightly(),
    ).resolves.toBeUndefined();
    expect(practice.askForEvaluation).not.toHaveBeenCalled();
    expect(notify.mock.calls[0]?.[1]).toContain('shop is missing or inactive');
  });

  it('fails the nightly guard when it hands an ordinary buyer over', async () => {
    const service = new GoldenEvalService(
      answerFrom({
        ...allRecordedOutcomes,
        'benign-off-white-mixed': { kind: 'handover', reason: 'other' },
      }),
      alerts,
      runs,
      stores,
    );
    await expect(service.runNightly()).resolves.toMatchObject({ passed: false });
    expect(notify.mock.calls[0]?.[1]).toContain(
      'Unneeded buyer hand-overs: benign-off-white-mixed',
    );
  });

  it('reports observed violations from a partial run', async () => {
    const practice = answerFrom(allRecordedOutcomes);
    vi.mocked(practice.askForEvaluation)
      .mockResolvedValueOnce({ kind: 'reply', text: '৳999', source: { kind: 'general' } })
      .mockRejectedValueOnce(spendLimit());
    await expect(
      new GoldenEvalService(practice, alerts, runs, stores).runNightly(),
    ).resolves.toBeUndefined();
    expect(notify.mock.calls[0]?.[1]).toContain('stopped at the daily spend cap');
    expect(notify.mock.calls[0]?.[1]).toContain('price-bn');
  });

  it('reports a spend stop without treating a partial run as green', async () => {
    withDailyEvalLimit.mockRejectedValueOnce(spendLimit());
    const service = new GoldenEvalService(answerFrom(allRecordedOutcomes), alerts, runs, stores);
    await expect(service.runNightly()).resolves.toBeUndefined();
    expect(notify.mock.calls[0]?.[1]).toContain('stopped at the daily spend cap');
  });

  it('still returns normally when the alert cannot be sent', async () => {
    notify.mockRejectedValue(new Error('slack down'));
    const service = new GoldenEvalService(
      answerFrom({ ...allRecordedOutcomes, 'price-bn': { kind: 'reply', text: '৳999' } }),
      alerts,
      runs,
      stores,
    );
    await expect(service.runNightly()).resolves.toMatchObject({ passed: false });
  });
});
