import { chatChannels } from '@dakly/contracts/chat-channels';

export const chatSorts = ['needs_you', 'unread', 'waiting'] as const;
// Comments are not a conversation channel: they have their own list, so the filter adds them here.
export const chatScreenChannels = [...chatChannels, 'comments'] as const;
