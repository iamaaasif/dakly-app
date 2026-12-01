import { describe, expect, it } from 'vitest';

import { summarizeSegmentRules } from './segment-summary';

describe('summarizeSegmentRules', () => {
  it('names each condition on one line', () => {
    expect(
      summarizeSegmentRules({
        match: 'all',
        conditions: [
          { field: 'order_count', operator: 'at_least', count: 2 },
          { field: 'district', operator: 'is_any_of', values: ['Dhaka', 'Gazipur'] },
          { field: 'total_spent', operator: 'at_least', amountPoisha: 3_000_000 },
        ],
      }),
    ).toBe('2+ orders, District Dhaka or Gazipur, Spent ৳30,000 or more');
  });

  it('calls a group of conditions custom rules', () => {
    expect(
      summarizeSegmentRules({
        match: 'any',
        conditions: [
          {
            match: 'all',
            conditions: [{ field: 'tag', operator: 'is_none_of', values: ['vip'] }],
          },
        ],
      }),
    ).toBe('Custom rules');
  });
});
