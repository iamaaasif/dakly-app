export type GuideLesson = {
  key: string;
  title: string;
  description: string;
  action: { label: string; href: string };
  steps: readonly string[];
  video?: { source: string; captions: string };
};

export type GuideTopic = {
  key: string;
  title: string;
  lessons: readonly GuideLesson[];
};

export const guideTopics: readonly GuideTopic[] = [
  {
    key: 'getting-started',
    title: 'Getting started',
    lessons: [
      {
        key: 'connect-facebook',
        title: 'Connect your Facebook Page',
        description: 'Bring messages and comments from your Facebook Page into Dakly.',
        action: { label: 'Open Integrations', href: '/integrations' },
        steps: [
          'Open Integrations and choose Messenger.',
          'Sign in to Facebook with an account that manages the Page.',
          'Select your Page and send it a test message to check that it arrives in Chats.',
        ],
      },
      {
        key: 'business-details',
        title: 'Add your business details',
        description: 'Set the details customers use to reach your shop.',
        action: { label: 'Open Store settings', href: '/settings' },
        steps: [
          'Under Store settings, check your business name and contact details.',
          'Add the shop address customers should use.',
          'Save your changes.',
        ],
      },
      {
        key: 'add-products',
        title: 'Add products',
        description: 'Create or import products with prices and stock levels.',
        action: { label: 'Open Products', href: '/products' },
        steps: [
          'Choose to add a product by hand or import your list.',
          'Enter a product name, price and any variants you sell.',
          'Review stock for each variant before you save.',
        ],
      },
      {
        key: 'phone-notifications',
        title: 'Turn on phone notifications',
        description: 'Get notified when a problem in your shop needs attention.',
        action: { label: 'Open Notification settings', href: '/settings?tab=notifications' },
        steps: [
          'Open Notification settings in the browser you want to use for alerts.',
          'Under This device, turn on browser notifications and allow the browser prompt.',
          'Choose when Fix now alerts should reach you and save.',
        ],
      },
      {
        key: 'invite-team',
        title: 'Invite your team',
        description: 'Give staff access to the work they need to do.',
        action: { label: 'Open Team and permissions', href: '/team' },
        steps: [
          'Open Team and permissions and choose to invite a member.',
          'Enter the contact details and select the role they should have.',
          'Send the invitation. The member gets access once they accept it.',
        ],
      },
    ],
  },
  {
    key: 'chats-and-ai',
    title: 'Chats and AI agent',
    lessons: [
      {
        key: 'one-inbox',
        title: 'See every chat in one inbox',
        description: 'Manage Messenger, Instagram and WhatsApp conversations together.',
        action: { label: 'Open Chats', href: '/chats' },
        steps: [
          'Connect your messaging accounts from Integrations.',
          'Open Chats and use the channel filters to narrow the inbox.',
          'Select a conversation to see its messages and reply.',
        ],
      },
      {
        key: 'ai-replies',
        title: 'Turn on AI auto-reply',
        description: 'Set up automatic replies for common customer questions.',
        action: { label: 'Open AI agent', href: '/ai-agent' },
        steps: [
          'Open the AI agent page and review the shop knowledge it can use.',
          'Review the reply settings and choose how the agent should handle conversations.',
          'Test with a question a customer often asks.',
        ],
      },
      {
        key: 'ai-knowledge',
        title: 'Teach the AI agent about your shop',
        description: 'Give your agent answers about delivery, policies and products.',
        action: { label: 'Open AI agent', href: '/ai-agent' },
        steps: [
          'Open the knowledge area of AI agent.',
          'Add an answer with details a customer can rely on, such as a delivery area or return window.',
          'Save it and test how the agent answers a related question.',
        ],
      },
      {
        key: 'chat-order',
        title: 'Create an order from a chat',
        description: 'Turn a customer conversation into an order.',
        action: { label: 'Open Chats', href: '/chats' },
        steps: [
          'Open the conversation and check the customer’s name and order details.',
          'Start an order and review items, quantities and delivery details.',
          'Save the order and confirm the details with the customer in the conversation.',
        ],
      },
    ],
  },
  {
    key: 'customers-and-segments',
    title: 'Customers and segments',
    lessons: [
      {
        key: 'import-customers',
        title: 'Add and import customers',
        description: 'Add one customer or import an existing customer list.',
        action: { label: 'Open Customers', href: '/customers' },
        steps: [
          'Open Customers and choose to add one customer or import a list.',
          'For a list, review how its columns map to the requested customer fields.',
          'Check the results for rows that need corrections.',
        ],
      },
      {
        key: 'khata-photo',
        title: 'Add customers from a khata photo',
        description: 'Review customer details read from a photo of your khata.',
        action: { label: 'Open Khata scan', href: '/customers/khata-scan' },
        steps: [
          'Take a clear photo of one page so the names and phone numbers are readable.',
          'Upload the photo from Khata scan.',
          'Check and correct the results before confirming.',
        ],
      },
      {
        key: 'smart-segment',
        title: 'Build a smart segment',
        description: 'Group customers by their purchase history or other shared details.',
        action: { label: 'Open Segments', href: '/segments' },
        steps: [
          'Start a new segment and give it a name.',
          'Set the conditions that define who should be included.',
          'Review the matching customers before you use the segment.',
        ],
      },
    ],
  },
  {
    key: 'campaigns-and-automation',
    title: 'Campaigns and automation',
    lessons: [
      {
        key: 'whatsapp-campaign',
        title: 'Send your first WhatsApp campaign',
        description: 'Reach customers who agreed to receive WhatsApp marketing.',
        action: { label: 'Open Campaigns', href: '/campaigns' },
        steps: [
          'Check that your WhatsApp number is connected and your marketing template is approved.',
          'Create a WhatsApp campaign and pick its audience and template.',
          'Preview the message and review the campaign before approving it.',
        ],
      },
      {
        key: 'sms-campaign',
        title: 'SMS campaigns and costs',
        description: 'Review who will receive a campaign and how much it will cost.',
        action: { label: 'Open Campaigns', href: '/campaigns' },
        steps: [
          'Start a campaign and choose SMS.',
          'Pick an audience and write the message.',
          'Review the recipient count and cost estimate before approving the send.',
        ],
      },
      {
        key: 'automation',
        title: 'Turn on a ready-made automation',
        description: 'Start with a workflow template and adjust it for your shop.',
        action: { label: 'Open Automations', href: '/automations' },
        steps: [
          'Browse the automation library and select a workflow.',
          'Check the trigger, timing and messages before publishing.',
          'After enabling it, review its activity to see how it runs.',
        ],
      },
    ],
  },
  {
    key: 'social-posts',
    title: 'Social posts',
    lessons: [
      {
        key: 'draft-post',
        title: 'Write a post with Dakly AI',
        description: 'Use your shop details to start a social post draft.',
        action: { label: 'Open Social hub', href: '/social' },
        steps: [
          'Start a new post and describe what you want to share.',
          'Review the generated draft and verify any product claims.',
          'Edit the draft before approving it.',
        ],
      },
      {
        key: 'schedule-post',
        title: 'Schedule a post',
        description: 'Choose where and when to publish a social post.',
        action: { label: 'Open My posts', href: '/social/posts' },
        steps: [
          'Open the post and check the connected accounts you want to publish to.',
          'Choose a publication date and time.',
          'Review the schedule and confirm.',
        ],
      },
      {
        key: 'post-calendar',
        title: 'Manage posts in the calendar',
        description: 'Check what is scheduled and review what has published.',
        action: { label: 'Open Calendar', href: '/social/posts?tab=calendar' },
        steps: [
          'Open Calendar in My posts.',
          'Move between dates to see what is scheduled.',
          'Open an item to review the content and its publishing status.',
        ],
      },
    ],
  },
  {
    key: 'orders-and-payments',
    title: 'Orders and payments',
    lessons: [
      {
        key: 'review-order',
        title: 'Review an order before delivery',
        description: 'Check the customer, items and amount due before confirming.',
        action: { label: 'Open Orders', href: '/orders' },
        steps: [
          'Open an order from To confirm.',
          'Review the items, delivery address and amount due.',
          'Confirm after you have checked the details with the customer.',
        ],
      },
      {
        key: 'record-advance',
        title: 'Record an advance payment',
        description: 'Record money already received so it is deducted from cash on delivery.',
        action: { label: 'Open Orders', href: '/orders' },
        steps: [
          'Create an order or edit an order that does not have an advance recorded yet.',
          'Enter the amount already collected under Payment.',
          'Check the remaining cash on delivery amount before saving.',
        ],
      },
      {
        key: 'print-order',
        title: 'Print invoices and labels',
        description: 'Prepare order paperwork before you pack for delivery.',
        action: { label: 'Open Orders', href: '/orders' },
        steps: [
          'Open the order you are packing.',
          'Use the print action and review the recipient and address.',
          'Choose your printer or save a PDF from the print window.',
        ],
      },
    ],
  },
  {
    key: 'billing',
    title: 'Billing',
    lessons: [
      {
        key: 'plans-and-credits',
        title: 'Upgrade your plan and buy AI credits',
        description: 'Review your current plan, usage and available credits.',
        action: { label: 'Open Plans and usage', href: '/billing/usage' },
        steps: [
          'Check your usage against your plan limits.',
          'Compare available plans or review the AI credit options.',
          'Check the price and included usage before confirming a purchase.',
        ],
      },
    ],
  },
];
