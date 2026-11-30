import { describe, expect, it } from 'vitest';

import { formatPercent } from './format-percent';

describe('formatPercent', () => {
  it('shows a ratio as a percent with two decimals', () => {
    expect(formatPercent(0.8045)).toBe('80.45%');
    expect(formatPercent(0)).toBe('0.00%');
  });
});
