import { z } from 'zod';

export const websiteWidgetPositions = ['right', 'left'] as const;

// A host name only: no scheme, port or path. "*.example.com" covers every sub-domain.
const allowedDomainSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(253)
  .regex(/^(\*\.)?([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)*[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/, {
    message: 'Enter a host name such as shop.com',
  });

// A page path, or a path ending in /* for every page below it. No query, fragment or spaces.
export const pageGreetingSchema = z.strictObject({
  path: z
    .string()
    .trim()
    .max(200)
    .regex(/^\/[^\s?#*]*(\/\*)?$/, {
      message: 'Start with / and no spaces, such as /shoes or /shop/*',
    }),
  greeting: z.string().trim().min(1).max(200),
});

export const websiteWidgetSettingsSchema = z.strictObject({
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  greeting: z.string().trim().min(1).max(200),
  // Shown when nobody can answer; the AI still replies once the channel is live.
  hoursMessage: z.string().trim().max(200),
  // Replaces `greeting` on matching pages. Shops saved before this existed have none.
  pageGreetings: z.array(pageGreetingSchema).max(20).default([]),
  position: z.enum(websiteWidgetPositions),
});

export const websiteChannelSettingsSchema = z.strictObject({
  allowedDomains: z.array(allowedDomainSchema).min(1).max(20),
  widget: websiteWidgetSettingsSchema,
});

export type WebsiteChannelSettings = z.infer<typeof websiteChannelSettingsSchema>;

export type WebsiteChannel = WebsiteChannelSettings & {
  channelConnectionId: string;
  // Practice mode until the shop goes live, like every other channel.
  isAiLive: boolean;
  // The last characters of the site key, to tell keys apart. The key itself is shown once.
  siteKeyHint: string;
  // When a page last loaded the widget; null until the code is on a page. The install screen reads it.
  widgetSeenAt: string | null;
  createdAt: string;
};

export type WebsiteChannelWithKey = WebsiteChannel & { siteKey: string };

// What the install screen offers before the shop changes anything.
export const websiteWidgetDefaults = {
  color: '#0049f7',
  greeting: 'Hi! How can we help?',
  hoursMessage: '',
  pageGreetings: [],
  position: 'right',
} as const satisfies z.infer<typeof websiteWidgetSettingsSchema>;
