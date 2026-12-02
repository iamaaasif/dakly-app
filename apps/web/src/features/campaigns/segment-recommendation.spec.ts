import { describe, expect, it } from 'vitest';

import type { SegmentListItem } from '@dakly/contracts/segments';

import { recommendSegment } from './segment-recommendation';

function segment(
  id: string,
  contactCount: number,
  condition: SegmentListItem['rules']['conditions'][number],
) {
  return {
    id,
    name: id,
    contactCount,
    rules: { match: 'all', conditions: [condition] },
  } as SegmentListItem;
}

const small = segment('small', 10, { field: 'order_count', operator: 'at_least', count: 2 });
const large = segment('large', 90, { field: 'order_count', operator: 'at_least', count: 1 });
const spenders = segment('spenders', 20, {
  field: 'total_spent',
  operator: 'at_least',
  amountPoisha: 3_000_000,
});
const once = segment('once', 50, { field: 'order_count', operator: 'at_most', count: 1 });
const all = [small, large, spenders, once];

describe('recommendSegment', () => {
  it('picks the largest segment of past buyers for a win back', () => {
    expect(recommendSegment('win_back', all)).toEqual({
      id: 'large',
      reason: 'People who have ordered before',
    });
  });

  it('picks big spenders for a VIP offer and newcomers for a welcome', () => {
    expect(recommendSegment('vip_offer', all)?.id).toBe('spenders');
    expect(recommendSegment('welcome', all)?.id).toBe('once');
  });

  it('recommends nothing without a goal, from scratch, or an empty fit', () => {
    expect(recommendSegment(null, all)).toBeUndefined();
    expect(recommendSegment('from_scratch', all)).toBeUndefined();
    expect(recommendSegment('welcome', [small])).toBeUndefined();
  });
});
