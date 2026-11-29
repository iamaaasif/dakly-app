import type { handoverReasons } from '@dakly/contracts/chats';

// Short words for why Dakly AI handed a chat to the team, shown on the row and the banner.
export const handoverReasonLabels: Record<(typeof handoverReasons)[number], string> = {
  asked_for_person: 'Asked for a person',
  complaint: 'Complaint',
  refund: 'Refund or exchange',
  discount: 'Discount request',
  angry: 'Upset customer',
  out_of_scope: 'Not in Knowledge',
  ready_to_buy: 'Ready to buy',
  ai_unavailable: 'AI could not answer',
  allowance_used: 'AI replies used up',
  ai_paused: 'AI paused by Dakly',
  store_read_only: 'Plan unpaid',
  other: 'Hand-over rule',
};

// What the owner reads when a practice message ends in a hand-over.
export const handoverExplanations: Record<(typeof handoverReasons)[number], string> = {
  asked_for_person: 'The customer asked for a person.',
  complaint: 'This sounds like a complaint.',
  refund: 'This is about a refund or exchange.',
  discount: 'The customer is asking for a discount.',
  angry: 'The customer sounds upset.',
  out_of_scope: 'Dakly does not have an answer for this in Knowledge.',
  ready_to_buy: 'The customer is ready to buy.',
  ai_unavailable: 'The AI could not answer right now. Try again in a minute.',
  allowance_used: 'This month’s AI replies are used up.',
  ai_paused: 'Dakly staff have paused AI replies for now, so a person will reply.',
  store_read_only: 'Your plan is unpaid, so AI replies are off and a person will reply.',
  other: 'Your hand-over rules send this to a person.',
};
