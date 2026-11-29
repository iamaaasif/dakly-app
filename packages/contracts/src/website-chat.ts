import { z } from 'zod';

import type { WebsiteChannelSettings } from './website-channel';

export const websiteSiteKeySchema = z.string().regex(/^dk_site_[A-Za-z0-9_-]{32}$/);

export const websiteChatSessionInputSchema = z.strictObject({
  siteKey: websiteSiteKeySchema,
  // The token from an earlier visit, so a returning visitor keeps their chat.
  visitorToken: z.string().min(1).max(2000).optional(),
});

export type WebsiteChatSessionInput = z.infer<typeof websiteChatSessionInputSchema>;

export type WebsiteChatSession = {
  visitorToken: string;
  expiresAt: string;
  // Null where the bot check is off (local runs); the first message then needs no token.
  botCheckSiteKey: string | null;
  widget: WebsiteChannelSettings['widget'];
};

export const websiteChatSendInputSchema = z.strictObject({
  // The widget makes it once per message, so a retry after a dropped connection stores one message.
  clientMessageId: z.uuid(),
  text: z.string().trim().min(1).max(2000),
  // Needed until the visitor has passed the bot check once.
  botCheckToken: z.string().min(1).max(4096).optional(),
});

export type WebsiteChatSendInput = z.infer<typeof websiteChatSendInputSchema>;

export const websiteChatHistoryQuerySchema = z.strictObject({
  // The id of the last message the widget already has; message ids sort by time.
  after: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export type WebsiteChatHistoryQuery = z.infer<typeof websiteChatHistoryQuerySchema>;

export type WebsiteChatMessage = {
  id: string;
  from: 'visitor' | 'shop';
  text: string;
  createdAt: string;
};

export type WebsiteChatHistory = { messages: WebsiteChatMessage[] };
