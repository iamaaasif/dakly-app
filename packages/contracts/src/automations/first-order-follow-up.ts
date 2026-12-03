import type { AutomationGraph } from './graph';

const sevenDays = 7 * 24 * 60;

const graph: AutomationGraph = {
  trigger: { key: 'order_placed', filters: [{ field: 'first_order' }] },
  reEntry: { rule: 'once' },
  workflowFilters: [],
  goal: null,
  exitConditions: [{ kind: 'order_cancelled' }],
  firstStepKey: 'wait',
  steps: {
    wait: { kind: 'wait', wait: { until: 'duration', minutes: sevenDays }, next: 'follow_up' },
    follow_up: {
      kind: 'send',
      category: 'marketing',
      channels: ['whatsapp', 'messenger', 'instagram'],
      message: {
        text: 'আপনার প্রথম অর্ডারটি কেমন লেগেছে? কিছু জানতে চাইলে এই চ্যাটেই জানাতে পারেন।',
        buttons: [],
      },
      ifNotReachable: 'skip',
      reviewBeforeSending: false,
      next: 'end',
    },
    end: { kind: 'exit' },
  },
};

export const firstOrderFollowUp = {
  name: 'First-order follow-up',
  description: 'Check in seven days after a customer places their first order.',
  libraryGoal: 'repeat_orders',
  category: 'post_purchase',
  needs: ['orders'],
  graph,
} as const;
