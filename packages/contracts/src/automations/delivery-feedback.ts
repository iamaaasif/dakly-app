import type { AutomationGraph } from './graph';

const graph: AutomationGraph = {
  trigger: { key: 'order_delivered', filters: [] },
  reEntry: { rule: 'every_time' },
  workflowFilters: [],
  goal: null,
  exitConditions: [{ kind: 'order_cancelled' }],
  firstStepKey: 'wait',
  steps: {
    wait: { kind: 'wait', wait: { until: 'duration', minutes: 2 * 60 }, next: 'ask' },
    ask: {
      kind: 'send',
      category: 'transactional',
      channels: ['whatsapp', 'messenger', 'instagram'],
      message: {
        text: '{first_name}, আপনার অর্ডার #{order_number} কেমন পেলেন? আপনার মতামত এই চ্যাটে জানাতে পারেন।',
        buttons: [],
      },
      ifNotReachable: 'skip',
      reviewBeforeSending: false,
      next: 'end',
    },
    end: { kind: 'exit' },
  },
};

export const deliveryFeedback = {
  name: 'Delivery feedback',
  description: 'Ask how an order arrived and invite a reply in the same chat.',
  libraryGoal: 'build_trust',
  category: 'post_purchase',
  needs: ['orders', 'channels'],
  graph,
} as const;
