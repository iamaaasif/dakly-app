// The Inbox folders. Snoozed and Resolved are states, not folders: see conversationStates.
export const conversationFolders = [
  'all',
  'mine',
  'unassigned',
  'unreplied',
  'ai_handling',
  'order_request',
  'not_customers',
  'spam',
] as const;

// Open covers needs_you, Snoozed is later and Resolved is done.
export const conversationStates = ['open', 'snoozed', 'resolved'] as const;
