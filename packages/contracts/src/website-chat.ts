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

export const VISITOR_REALTIME_PATH = '/realtime/visitor';
// Browsers cannot set headers on a WebSocket, and a token in the URL would reach access logs, so the
// visitor token travels as the second value of `Sec-WebSocket-Protocol`.
export const VISITOR_REALTIME_PROTOCOL = 'dakly.visitor.v1';
export const VISITOR_REPLAY_LIMIT = 100;

// Frames from the server to the widget. Only `message` frames carry an id and can be replayed;
// `typing` and `seen` are lost if nobody is connected, which is fine for a passing signal.
export const visitorServerFrameSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('ready') }),
  z.object({ type: z.literal('heartbeat') }),
  z.object({
    type: z.literal('message'),
    id: z.uuid(),
    data: z.object({
      id: z.uuid(),
      from: z.enum(['visitor', 'shop']),
      text: z.string(),
      createdAt: z.string(),
    }),
  }),
  z.object({ type: z.literal('typing'), data: z.object({ isTyping: z.boolean() }) }),
  // The shop has read the chat up to this time, so the widget marks earlier messages as seen.
  z.object({ type: z.literal('seen'), data: z.object({ seenAt: z.string() }) }),
]);
export type VisitorServerFrame = z.infer<typeof visitorServerFrameSchema>;

export const visitorClientFrameSchema = z.strictObject({
  type: z.literal('resume'),
  lastId: z.uuid().optional(),
});

// The long-poll fallback is stateless: the widget names the last message it has, and the answer is
// what came after it, or whatever signal arrives within 25 seconds.
export const websiteChatPollInputSchema = z.strictObject({ lastId: z.uuid().optional() });
export type WebsiteChatPollInput = z.infer<typeof websiteChatPollInputSchema>;
export type WebsiteChatPollResponse = { frames: VisitorServerFrame[] };
