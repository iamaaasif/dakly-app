import { z } from 'zod';

import { conversationFolders, conversationStates } from '@dakly/contracts/conversation-lists';

import { chatScreenChannels, chatSorts } from './chat-screen-constants';

export const chatScreenQuerySchema = z.strictObject({
  folder: z.enum(conversationFolders).default('all'),
  state: z.enum(conversationStates).default('open'),
  channel: z.enum(chatScreenChannels).optional(),
  sort: z.enum(chatSorts).default('needs_you'),
  // The list's search words; a name, a phone number or the start of one.
  q: z.string().trim().min(1).max(120).optional(),
  assignee: z.uuid().optional(),
  // A label is a contact tag.
  label: z.string().trim().min(1).max(50).optional(),
  // The conversation open beside the list.
  chat: z.uuid().optional(),
  // On a narrow screen the customer panel takes the place of the thread.
  panel: z.literal('customer').optional(),
  // The post open in the Comments view: its id on Meta.
  post: z.string().min(1).max(200).optional(),
});

export type ChatScreenQuery = z.infer<typeof chatScreenQuerySchema>;
