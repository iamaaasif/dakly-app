// Plain one-line answers to a customer's "stop" or "start". They promise only what Dakly does:
// marketing messages. Orders and delivery updates for an order they placed still arrive.
export const consentConfirmation = {
  withdrawn: {
    english:
      'You will not get offers or promotional messages from us any more. Updates about your orders will still reach you. Reply START to get offers again.',
    bangla:
      'আপনি আর আমাদের অফার বা প্রচারের মেসেজ পাবেন না। আপনার অর্ডারের আপডেট আগের মতোই পাবেন। আবার অফার পেতে START লিখুন।',
  },
  granted: {
    english: 'You are subscribed again and will get our offers. Reply STOP any time to stop them.',
    bangla:
      'আপনি আবার সাবস্ক্রাইব করেছেন, এখন থেকে আমাদের অফার পাবেন। বন্ধ করতে যেকোনো সময় STOP লিখুন।',
  },
} as const;
