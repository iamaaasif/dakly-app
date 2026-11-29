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
