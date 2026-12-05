import type { CreateSegmentInput, SegmentCondition } from '@dakly/contracts/segments';

export const segmentStarterKeys = ['one-time', 'repeat'] as const;
export type SegmentStarter = (typeof segmentStarterKeys)[number];

export const segmentStarters: Record<SegmentStarter, CreateSegmentInput & { description: string }> =
  {
    'one-time': {
      name: 'One-time customers',
      description: 'Customers who placed exactly one order.',
      rules: orderRules([
        { field: 'order_count', operator: 'at_least', count: 1 },
        { field: 'order_count', operator: 'at_most', count: 1 },
      ]),
    },
    repeat: {
      name: 'Repeat customers',
      description: 'Customers who placed at least two orders.',
      rules: orderRules([{ field: 'order_count', operator: 'at_least', count: 2 }]),
    },
  };

function orderRules(conditions: SegmentCondition[]): CreateSegmentInput['rules'] {
  return { match: 'all', conditions: [{ match: 'all', conditions }] };
}
