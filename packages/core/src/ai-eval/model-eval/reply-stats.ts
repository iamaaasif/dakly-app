import type { MeterTotals } from './eval-meter';

// What one answered chat cost: the wall-clock time of the whole reply loop, and the meter's change over it.
export type ReplyRun = {
  caseId: string;
  latencyMs: number;
  rounds: number;
  inputTokens: number;
  cachedInputTokens: number;
  outputTokens: number;
  microUsd: number;
};

const empty: MeterTotals = {
  calls: 0,
  inputTokens: 0,
  cachedInputTokens: 0,
  outputTokens: 0,
  microUsd: 0,
};

export function replyRunBetween(
  caseId: string,
  latencyMs: number,
  before: MeterTotals | undefined,
  after: MeterTotals | undefined,
): ReplyRun {
  const start = before ?? empty;
  const end = after ?? empty;
  return {
    caseId,
    latencyMs,
    rounds: end.calls - start.calls,
    inputTokens: end.inputTokens - start.inputTokens,
    cachedInputTokens: end.cachedInputTokens - start.cachedInputTokens,
    outputTokens: end.outputTokens - start.outputTokens,
    microUsd: end.microUsd - start.microUsd,
  };
}

// Nearest-rank percentile, so a small run never reports a time no chat took.
export function percentile(values: number[], fraction: number) {
  if (!values.length) return 0;
  const sorted = [...values].sort((first, second) => first - second);
  return sorted[Math.max(Math.ceil(fraction * sorted.length) - 1, 0)] ?? 0;
}

export function summarizeReplyRuns(runs: ReplyRun[]) {
  const count = Math.max(runs.length, 1);
  const sum = (pick: (run: ReplyRun) => number) =>
    runs.reduce((total, run) => total + pick(run), 0);
  const latencies = runs.map(({ latencyMs }) => latencyMs);
  return {
    p50Ms: percentile(latencies, 0.5),
    p95Ms: percentile(latencies, 0.95),
    roundsPerChat: sum(({ rounds }) => rounds) / count,
    inputTokensPerChat: sum(({ inputTokens }) => inputTokens) / count,
    cachedInputTokensPerChat: sum(({ cachedInputTokens }) => cachedInputTokens) / count,
    outputTokensPerChat: sum(({ outputTokens }) => outputTokens) / count,
    microUsdPerChat: sum(({ microUsd }) => microUsd) / count,
  };
}

export const seconds = (milliseconds: number) => `${(milliseconds / 1000).toFixed(1)}s`;
