import { expect, it } from 'vitest';

import { EvalMeter } from './eval-meter';

it('keeps a total read before a call unchanged when the call is recorded', () => {
  const meter = new EvalMeter(10_000_000);
  const usage = { inputTokens: 100, cachedInputTokens: 0, outputTokens: 20 };
  meter.record('reply:gpt-6-luna', 'gpt-6-luna', usage);
  const before = meter.totals('reply:gpt-6-luna');
  meter.record('reply:gpt-6-luna', 'gpt-6-luna', usage);
  expect(before).toMatchObject({ calls: 1, outputTokens: 20 });
  expect(meter.totals('reply:gpt-6-luna')).toMatchObject({ calls: 2, outputTokens: 40 });
});

it('reports each call spend before it can throw at the limit', () => {
  const spent: number[] = [];
  const meter = new EvalMeter(1, (microUsd) => spent.push(microUsd));
  const usage = { inputTokens: 1000, cachedInputTokens: 0, outputTokens: 100 };
  expect(() => meter.record('reply:gpt-6-luna', 'gpt-6-luna', usage)).toThrow('Spend limit');
  expect(spent).toHaveLength(1);
  expect(spent[0]).toBeGreaterThan(1);
});
