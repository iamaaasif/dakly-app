import type { AutomationGraph } from './graph';

const graph: AutomationGraph = {
  trigger: { key: 'order_delivered', filters: [] },
  reEntry: { rule: 'every_days', days: 30 },
  workflowFilters: [],
  goal: { kind: 'placed_order' },
  exitConditions: [{ kind: 'order_cancelled' }],
  firstStepKey: 'wait',
  steps: {
    wait: { kind: 'wait', wait: { until: 'duration', minutes: 24 * 60 }, next: 'recommend' },
    recommend: {
      kind: 'send',
      category: 'marketing',
      channels: ['whatsapp', 'messenger', 'instagram'],
      message: {
        text: '{first_name}, কেনাকাটার জন্য ধন্যবাদ। আমাদের অন্য পণ্যগুলো দেখতে পারেন: {link}',
        buttons: [],
        trackLinks: true,
      },
      ifNotReachable: 'skip',
      reviewBeforeSending: false,
      next: 'end',
    },
    end: { kind: 'exit' },
  },
};

export const crossSellAfterDelivery = {
  name: 'Cross-sell after delivery',
  description: 'Invite a buyer to browse more products on your shop website after delivery.',
  libraryGoal: 'repeat_orders',
  category: 'post_purchase',
  needs: ['orders', 'channels'],
  graph,
} as const;
