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
