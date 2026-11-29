import { describe, expect, it } from 'vitest';

import { percentile, replyRunBetween, summarizeReplyRuns } from './reply-stats';

const totals = (calls: number, inputTokens: number, outputTokens: number, microUsd: number) => ({
  calls,
  inputTokens,
  cachedInputTokens: inputTokens / 2,
  outputTokens,
  microUsd,
});

describe('reply stats', () => {
  it('takes the nearest-rank percentile', () => {
    const latencies = [900, 100, 500, 300, 700, 200, 400, 600, 800, 1000];
    expect(percentile(latencies, 0.5)).toBe(500);
    expect(percentile(latencies, 0.95)).toBe(1000);
    expect(percentile([], 0.5)).toBe(0);
  });

  it('measures one chat as the change in the meter', () => {
    const run = replyRunBetween('case-1', 1200, totals(3, 1000, 100, 50), totals(5, 2500, 180, 90));
    expect(run).toMatchObject({ rounds: 2, inputTokens: 1500, outputTokens: 80, microUsd: 40 });
  });

  it('counts a chat from an empty meter', () => {
    const run = replyRunBetween('case-1', 800, undefined, totals(2, 600, 40, 20));
    expect(run).toMatchObject({ rounds: 2, inputTokens: 600, microUsd: 20 });
  });

  it('averages rounds, tokens and cost over the chats', () => {
    const runs = [
      replyRunBetween('a', 1000, undefined, totals(1, 1000, 100, 10)),
      replyRunBetween('b', 3000, totals(1, 1000, 100, 10), totals(4, 4000, 300, 70)),
    ];
    expect(summarizeReplyRuns(runs)).toMatchObject({
      p50Ms: 1000,
      p95Ms: 3000,
      roundsPerChat: 2,
      inputTokensPerChat: 2000,
      outputTokensPerChat: 150,
      microUsdPerChat: 35,
    });
  });
});
