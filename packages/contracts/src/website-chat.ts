import { z } from 'zod';

import { ownNameSchema } from './contact-name';
import { bdMobileSchema } from './phone';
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
  // Whether the AI answers visitors now. The widget shows the shop's "nobody is here" note only when it does not.
  isAiLive: boolean;
};

export const WEBSITE_CHAT_MAX_PHOTOS = 3;
export const WEBSITE_CHAT_PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const WEBSITE_CHAT_PHOTO_MAX_BYTES = 5 * 1024 * 1024;

const pageUrlSchema = z
  .url({ protocol: /^https?$/ })
  .max(500)
  .transform((url) => url.replace(/[?#].*$/, ''));

export const websiteChatSendInputSchema = z
  .strictObject({
    // The widget makes it once per message, so a retry after a dropped connection stores one message.
    clientMessageId: z.uuid(),
    text: z.string().trim().max(2000).default(''),
    // Photos the visitor uploaded first, such as a payment screenshot.
    uploadIds: z.array(z.uuid()).max(WEBSITE_CHAT_MAX_PHOTOS).default([]),
    // The page the visitor wrote from, so staff see what they were looking at. Query and fragment
    // are dropped so a token or an email in the address is never kept.
    pageUrl: pageUrlSchema.optional(),
    // Needed until the visitor has passed the bot check once.
    botCheckToken: z.string().min(1).max(4096).optional(),
  })
  .refine(({ text, uploadIds }) => text.length > 0 || uploadIds.length > 0, {
    message: 'Write a message or add a photo',
  });

export type WebsiteChatSendInput = z.infer<typeof websiteChatSendInputSchema>;

export const websiteChatHistoryQuerySchema = z.strictObject({
  // The id of the last message the widget already has; message ids sort by time.
  after: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export type WebsiteChatHistoryQuery = z.infer<typeof websiteChatHistoryQuerySchema>;

// What a visitor sees of a product card. A photo is a short-lived link, never the stored key.
export const websiteChatCardSchema = z.object({
  elements: z.array(
    z.object({
      title: z.string(),
      subtitle: z.string(),
      imageUrl: z.string().optional(),
      buttons: z.array(
        z.discriminatedUnion('type', [
          z.object({ type: z.literal('postback'), title: z.string() }),
          z.object({ type: z.literal('link'), title: z.string(), url: z.string() }),
        ]),
      ),
    }),
  ),
});
export type WebsiteChatCard = z.infer<typeof websiteChatCardSchema>;

export const websiteChatMessageSchema = z.object({
  id: z.uuid(),
  from: z.enum(['visitor', 'shop']),
  text: z.string(),
  createdAt: z.string(),
  imageUrl: z.string().optional(),
  card: websiteChatCardSchema.optional(),
});
export type WebsiteChatMessage = z.infer<typeof websiteChatMessageSchema>;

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
    data: websiteChatMessageSchema,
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

// A visitor asks for a place to put one photo; the answer is a link good for one PUT of exactly
// this type and size.
export const websiteChatUploadInputSchema = z.strictObject({
  contentType: z.enum(WEBSITE_CHAT_PHOTO_TYPES),
  sizeBytes: z.number().int().min(1).max(WEBSITE_CHAT_PHOTO_MAX_BYTES),
  // Sent on the retry after a refusal that asked for the bot check.
  botCheckToken: z.string().min(1).max(4096).optional(),
});
export type WebsiteChatUploadInput = z.infer<typeof websiteChatUploadInputSchema>;
export type WebsiteChatUpload = { uploadId: string; uploadUrl: string; expiresInSeconds: number };

// The visitor's own number, asked for after the shop's first reply.
export const websiteChatPhoneInputSchema = z.strictObject({ phone: bdMobileSchema });
export type WebsiteChatPhoneInput = z.infer<typeof websiteChatPhoneInputSchema>;

export const websiteChatLanguages = ['en', 'bn'] as const;

// A visitor asking the shop to call. It is stored as one message in the visitor's own words, so
// staff see it in the chat, and the number goes to the profile like the phone ask.
export const websiteChatCallbackInputSchema = z.strictObject({
  clientMessageId: z.uuid(),
  phone: bdMobileSchema,
  note: z.string().trim().max(300).default(''),
  // The language of the widget, so the message reads the same to the visitor and to staff.
  language: z.enum(websiteChatLanguages),
  pageUrl: pageUrlSchema.optional(),
  botCheckToken: z.string().min(1).max(4096).optional(),
});
export type WebsiteChatCallbackInput = z.infer<typeof websiteChatCallbackInputSchema>;

// Details the shop's own page passes for a visitor it knows, such as a logged-in customer. They
// come from the visitor's browser, so they are never treated as verified: each one fills an empty
// profile field only, and nothing here is matched or merged by email.
export const websiteChatIdentifyInputSchema = z
  .strictObject({
    name: ownNameSchema.optional(),
    email: z.email().max(254).optional(),
    phone: bdMobileSchema.optional(),
  })
  .refine(({ name, email, phone }) => Boolean(name ?? email ?? phone), {
    message: 'Give a name, an email or a phone number',
  });
export type WebsiteChatIdentifyInput = z.infer<typeof websiteChatIdentifyInputSchema>;
