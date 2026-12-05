import { releaseOneMessagingChannels } from '../channels';
import { type AutomationPrerequisite } from './catalogue';
import { crossSellAfterDelivery } from './cross-sell-after-delivery';
import { deliveryFeedback } from './delivery-feedback';
import { firstOrderFollowUp } from './first-order-follow-up';
import {
  type AutomationChannel,
  type AutomationGraph,
  type AutomationStep,
  type sendCategories,
} from './graph';

// Library types in feature 09. AUTO-R2 ranks marketing sends by Abandoned, Welcome, then other categories.
export const templateCategories = [
  'transactional',
  'abandoned',
  'welcome',
  'post_purchase',
  'win_back',
  'special_occasion',
] as const;

export const templateGoals = [
  'convert_subscribers',
  'recover_sales',
  'build_trust',
  'repeat_orders',
] as const;

type AutomationTemplate = {
  name: string;
  description: string;
  libraryGoal: (typeof templateGoals)[number];
  category: (typeof templateCategories)[number];
  needs: readonly AutomationPrerequisite[];
  graph: AutomationGraph;
};

const HOUR = 60;
const DAY = 24 * HOUR;
// Once every 30 days is the default re-entry rule (feature 09).
const DEFAULT_RE_ENTRY = { rule: 'every_days', days: 30 } as const;
const MARKETING_CHANNELS = (['whatsapp', 'messenger', 'sms'] as const).filter((channel) =>
  releaseOneMessagingChannels.includes(channel),
);
const end: AutomationStep = { kind: 'exit' };

function send(
  category: (typeof sendCategories)[number],
  channels: readonly AutomationChannel[],
  text: string,
  next: string,
): Extract<AutomationStep, { kind: 'send' }> {
  const message = { text, buttons: [] };
  const settings = { ifNotReachable: 'skip', reviewBeforeSending: false } as const;
  return { kind: 'send', category, channels: [...channels], message, next, ...settings };
}

function confirmOrderSend(text: string, next: string): AutomationStep {
  return {
    ...send('transactional', ['messenger'], text, next),
    message: {
      text,
      buttons: [
        { key: 'confirm', label: 'Confirm order' },
        { key: 'cancel', label: 'Cancel order' },
      ],
    },
  };
}

function wait(minutes: number, next: string): AutomationStep {
  return { kind: 'wait', wait: { until: 'duration', minutes }, next };
}

// The release 1 templates that run before Orders. Use template copies a graph into the store as a
// draft. Templates that need Orders, store sync or the tracking script come with their source.
export const automationTemplates = {
  welcome_new_subscriber: {
    name: 'Welcome new subscribers',
    description: 'Thank new subscribers and follow up with a link to your shop.',
    libraryGoal: 'convert_subscribers',
    category: 'welcome',
    needs: [],
    graph: {
      trigger: { key: 'consent_given', filters: [] },
      reEntry: { rule: 'once' },
      workflowFilters: [],
      goal: { kind: 'placed_order' },
      exitConditions: [],
      firstStepKey: 'welcome',
      steps: {
        welcome: send(
          'marketing',
          MARKETING_CHANNELS,
          '{first_name}, আমাদের সাথে থাকার জন্য ধন্যবাদ! নতুন পণ্য আর অফার সবার আগে জানাবো।',
          'wait',
        ),
        wait: wait(2 * DAY, 'best_sellers'),
        best_sellers: send('marketing', ['messenger'], 'আমাদের দোকানের পণ্যগুলো দেখুন: {link}', 'end'),
        end,
      },
    },
  },
  // Inside the Messenger window only, so it sends on Messenger and nothing else.
  chat_follow_up: {
    name: 'Chat follow-up',
    description: 'Check whether a shopper needs more help after a chat.',
    libraryGoal: 'recover_sales',
    category: 'abandoned',
    needs: ['channels'],
    graph: {
      trigger: { key: 'chat_started', filters: [{ field: 'channel', channels: ['messenger'] }] },
      reEntry: DEFAULT_RE_ENTRY,
      workflowFilters: [],
      goal: { kind: 'placed_order' },
      exitConditions: [{ kind: 'replied' }],
      firstStepKey: 'wait',
      steps: {
        wait: wait(2 * HOUR, 'follow_up'),
        follow_up: send(
          'marketing',
          ['messenger'],
          '{first_name}, আপনার প্রশ্নের উত্তর পেয়েছেন? অর্ডার করতে চাইলে এখানেই জানান।',
          'end',
        ),
        end,
      },
    },
  },
  back_in_stock: {
    name: 'Back in stock',
    description: 'Let shoppers know when a product is available again.',
    libraryGoal: 'recover_sales',
    category: 'abandoned',
    needs: ['products'],
    graph: {
      trigger: { key: 'back_in_stock', filters: [] },
      reEntry: { rule: 'every_time' },
      workflowFilters: [],
      goal: { kind: 'placed_order' },
      exitConditions: [],
      firstStepKey: 'notify',
      steps: {
        notify: send(
          'marketing',
          MARKETING_CHANNELS,
          '{first_name}, {product} আবার স্টকে এসেছে। অর্ডার করুন: {link}',
          'end',
        ),
        end,
      },
    },
  },
  // The goal is an order within the 7 days the run waits after the greeting.
  birthday: {
    name: 'Birthday',
    description: 'Send a birthday greeting using the date saved on the customer.',
    libraryGoal: 'build_trust',
    category: 'special_occasion',
    needs: ['birthdays'],
    graph: {
      trigger: { key: 'birthday', filters: [] },
      reEntry: DEFAULT_RE_ENTRY,
      workflowFilters: [],
      goal: { kind: 'placed_order' },
      exitConditions: [],
      firstStepKey: 'morning',
      steps: {
        morning: { kind: 'wait', wait: { until: 'time_of_day', time: '10:00' }, next: 'greeting' },
        greeting: send(
          'marketing',
          MARKETING_CHANNELS,
          'শুভ জন্মদিন, {first_name}! আপনার দিনটি সুন্দর কাটুক।',
          'wait_week',
        ),
        wait_week: wait(7 * DAY, 'end'),
        end,
      },
    },
  },
  // Runs on every new COD order, and leaves as soon as the order is confirmed or cancelled, so an
  // order saved as confirmed gets no message.
  cod_order_confirmation: {
    name: 'COD order confirmation',
    description: 'Ask the customer to confirm or cancel a cash on delivery order.',
    libraryGoal: 'build_trust',
    category: 'transactional',
    needs: ['orders'],
    graph: {
      trigger: {
        key: 'order_placed',
        filters: [{ field: 'payment_status', statuses: ['cod_pending'] }],
      },
      reEntry: { rule: 'every_time' },
      workflowFilters: [],
      goal: null,
      exitConditions: [{ kind: 'order_confirmed' }, { kind: 'order_cancelled' }],
      firstStepKey: 'ask',
      steps: {
        ask: confirmOrderSend(
          'আপনার অর্ডার #{order_number} ({order_total}) পেয়েছি। নিশ্চিত বা বাতিল করতে নিচের বোতাম চাপুন।',
          'wait',
        ),
        wait: wait(6 * HOUR, 'remind'),
        remind: confirmOrderSend(
          'অর্ডার #{order_number} এখনো নিশ্চিত হয়নি। নিশ্চিত বা বাতিল করতে নিচের বোতাম চাপুন।',
          'end',
        ),
        end,
      },
    },
  },
  // Staff move the order to With courier (D21), so this is the shipped message without a courier
  // tracking link; the link comes with the courier connection.
  shipped_order: {
    name: 'Order shipped',
    description: 'Tell the customer their order is on its way.',
    libraryGoal: 'build_trust',
    category: 'transactional',
    needs: ['orders'],
    graph: {
      trigger: { key: 'order_shipped', filters: [] },
      reEntry: { rule: 'every_time' },
      workflowFilters: [],
      goal: null,
      exitConditions: [{ kind: 'order_cancelled' }],
      firstStepKey: 'shipped',
      steps: {
        shipped: send(
          'transactional',
          ['messenger'],
          '{first_name}, আপনার অর্ডার #{order_number} কুরিয়ারে পাঠানো হয়েছে।',
          'end',
        ),
        end,
      },
    },
  },
  delivery_feedback: deliveryFeedback,
  cross_sell_after_delivery: crossSellAfterDelivery,
  thank_you_first_order: {
    name: 'Thank you after the first order',
    description: 'Thank a new customer the day after their first order.',
    libraryGoal: 'repeat_orders',
    category: 'post_purchase',
    needs: ['orders'],
    graph: {
      trigger: { key: 'order_placed', filters: [{ field: 'first_order' }] },
      reEntry: { rule: 'once' },
      workflowFilters: [],
      goal: null,
      exitConditions: [{ kind: 'order_cancelled' }],
      firstStepKey: 'wait',
      steps: {
        wait: wait(DAY, 'thanks'),
        thanks: send(
          'marketing',
          MARKETING_CHANNELS,
          '{first_name}, প্রথম অর্ডারের জন্য ধন্যবাদ! আপনার অর্ডার #{order_number} নিয়ে কিছু জানার থাকলে আমাদের জানান।',
          'end',
        ),
        end,
      },
    },
  },
  first_order_follow_up: firstOrderFollowUp,
  cancellation_follow_up: {
    name: 'Cancellation follow-up',
    description: 'Ask a customer whose order was cancelled whether you can help.',
    libraryGoal: 'recover_sales',
    category: 'post_purchase',
    needs: ['orders'],
    graph: {
      trigger: { key: 'order_cancelled', filters: [] },
      reEntry: DEFAULT_RE_ENTRY,
      workflowFilters: [],
      goal: { kind: 'placed_order' },
      exitConditions: [],
      firstStepKey: 'wait',
      steps: {
        wait: wait(DAY, 'ask'),
        ask: send(
          'marketing',
          MARKETING_CHANNELS,
          '{first_name}, আপনার অর্ডার #{order_number} বাতিল হয়েছে। কোনো সমস্যা হয়ে থাকলে আমাদের জানান, আমরা সাহায্য করব।',
          'end',
        ),
        end,
      },
    },
  },
  // Prices go only in the private reply and come from the catalogue, so the public lines hold no
  // number, price or link. They also do not say a DM or a price was sent, because the private reply
  // can be skipped. The private reply is first because Meta allows one per comment.
  comment_to_dm_price: {
    name: 'Comment to DM: price on request',
    description: 'Answer a price comment in the inbox and say so under the post.',
    libraryGoal: 'convert_subscribers',
    category: 'welcome',
    needs: ['channels'],
    graph: {
      trigger: {
        key: 'comment_on_post',
        filters: [
          {
            field: 'keywords',
            keywords: ['price', 'dam', 'dam koto', 'rate', 'pp', 'দাম', 'দাম কত', 'প্রাইস'],
          },
        ],
      },
      reEntry: { rule: 'once' },
      workflowFilters: [],
      goal: { kind: 'placed_order' },
      exitConditions: [],
      firstStepKey: 'private',
      steps: {
        private: {
          kind: 'action',
          action: {
            action: 'send_private_reply',
            text: 'আসসালামু আলাইকুম! আপনার প্রশ্নের জন্য ধন্যবাদ। দাম আর ডিটেইল নিচে দিলাম, অর্ডার করতে চাইলে এখানেই জানান।',
            includeProduct: true,
          },
          next: 'public',
        },
        public: {
          kind: 'action',
          action: {
            action: 'reply_to_comment',
            lines: ['আপনাকে ইনবক্সে জানাচ্ছি', 'Inbox e janacchi', 'We will message you'],
          },
          next: 'end',
        },
        end,
      },
    },
  },
  // Messenger and Instagram allow a free-form message for 24 hours after the customer's last one.
  price_question_in_chat: {
    name: 'Price question in chat',
    description: 'Tag shoppers who ask a price and check in if they go quiet.',
    libraryGoal: 'recover_sales',
    category: 'abandoned',
    needs: ['channels'],
    graph: {
      trigger: {
        key: 'message_received',
        filters: [
          { field: 'channel', channels: ['messenger', 'instagram'] },
          { field: 'intent', intents: ['price'] },
        ],
      },
      reEntry: DEFAULT_RE_ENTRY,
      workflowFilters: [],
      goal: { kind: 'placed_order' },
      exitConditions: [{ kind: 'replied' }],
      firstStepKey: 'tag',
      steps: {
        tag: { kind: 'action', action: { action: 'add_tag', tag: 'asked_price' }, next: 'wait' },
        wait: wait(3 * HOUR, 'follow_up'),
        follow_up: send(
          'marketing',
          ['messenger', 'instagram'],
          '{first_name}, দামের বিষয়ে আর কিছু জানতে চান? পছন্দ হলে এখানেই অর্ডার করতে পারেন।',
          'end',
        ),
        end,
      },
    },
  },
  order_intent_follow_up: {
    name: 'Order intent follow-up',
    description: 'Tell the team when a shopper wants to order, then check in.',
    libraryGoal: 'recover_sales',
    category: 'abandoned',
    needs: ['channels'],
    graph: {
      trigger: {
        key: 'message_received',
        filters: [
          { field: 'channel', channels: ['messenger', 'instagram'] },
          { field: 'intent', intents: ['order'] },
        ],
      },
      reEntry: DEFAULT_RE_ENTRY,
      workflowFilters: [],
      goal: { kind: 'placed_order' },
      exitConditions: [{ kind: 'replied' }],
      firstStepKey: 'notify',
      steps: {
        notify: {
          kind: 'action',
          action: { action: 'notify_team', text: 'A customer wants to order. Check the chat.' },
          next: 'wait',
        },
        wait: wait(HOUR, 'follow_up'),
        follow_up: send(
          'marketing',
          ['messenger', 'instagram'],
          '{first_name}, অর্ডারটা কনফার্ম করতে নাম, ফোন নম্বর আর ঠিকানা পাঠিয়ে দিন।',
          'end',
        ),
        end,
      },
    },
  },
} satisfies Record<string, AutomationTemplate>;
export type TemplateKey = keyof typeof automationTemplates;
