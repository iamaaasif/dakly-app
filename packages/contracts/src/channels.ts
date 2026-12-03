import { z } from 'zod';

export const releaseOneMessagingChannels: readonly (
  'messenger' | 'instagram' | 'whatsapp' | 'email' | 'sms'
)[] = ['messenger', 'instagram', 'whatsapp', 'email'];

export const channelConnectionKinds = [
  'facebook_page',
  'instagram',
  'whatsapp',
  'website',
] as const;
export const channelConnectionStatuses = ['active', 'needs_reconnect', 'disconnected'] as const;
// Chat channels. SMS is sent through Dakly's own SMS driver and is never a chat.
export const chatChannels = ['messenger', 'instagram', 'whatsapp', 'website'] as const;

// Meta chats are the only ones Dakly sends through a vendor; WhatsApp sending is not built and a
// website visitor reads replies from the chat history (pushed by the socket in WSC-3).
export function isMetaChatChannel(
  channel: (typeof chatChannels)[number],
): channel is 'messenger' | 'instagram' {
  return channel === 'messenger' || channel === 'instagram';
}
export const smsSenderIdStatuses = ['requested', 'in_review', 'approved', 'rejected'] as const;

const metaGrantIdSchema = z.string().regex(/^[a-zA-Z0-9_-]{43}$/);

export const metaAuthorizationInputSchema = z.strictObject({
  state: metaGrantIdSchema,
  code: z.string().min(1).max(4096),
});

export type MetaAuthorizationInput = z.infer<typeof metaAuthorizationInputSchema>;
export type MetaAuthorizationStart = { authorizationUrl: string };
export type MetaAuthorizationAccounts = {
  selectionId: string;
  pages: {
    id: string;
    name: string;
    instagram: { id: string; name: string } | null;
  }[];
};

export type WhatsAppSignupConfiguration = { appId: string; configId: string };

// The ids come from Meta's pop-up in the browser; the server checks them against the code's token.
export const whatsappSignupInputSchema = z.strictObject({
  code: z.string().min(1).max(4096),
  wabaId: z.string().regex(/^\d{1,32}$/),
  phoneNumberId: z.string().regex(/^\d{1,32}$/),
  // The number stays on the WhatsApp Business app on the shop's phone, so Meta needs no registration.
  coexistence: z.boolean(),
});

export type WhatsAppSignupInput = z.infer<typeof whatsappSignupInputSchema>;

export const channelConnectionListQuerySchema = z.strictObject({
  cursor: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export type ChannelConnectionListQuery = z.infer<typeof channelConnectionListQuerySchema>;

export type ChannelConnection = {
  id: string;
  kind: (typeof channelConnectionKinds)[number];
  displayName: string;
  externalAccountId: string;
  status: (typeof channelConnectionStatuses)[number];
  // False while the channel is in practice mode: the AI answers only testers until Go live.
  isAiLive: boolean;
  // Read from Meta daily; null until the first read and for WhatsApp.
  followerCount: number | null;
  tokenExpiresAt: string | null;
  connectedAt: string;
  disconnectedAt: string | null;
  // Only for a WhatsApp number: what the shop sees on the card.
  whatsapp?: {
    displayPhoneNumber: string | null;
    // Meta's raw rating (GREEN, YELLOW, RED) and tier (TIER_1K, ...); null until Meta reports one.
    qualityRating: string | null;
    messagingTier: string | null;
  } | null;
};

export const metaSelectionInputSchema = z.strictObject({
  selectionId: metaGrantIdSchema,
  accounts: z
    .array(
      z.strictObject({
        kind: z.enum(['facebook_page', 'instagram']),
        externalAccountId: z.string().regex(/^\d{1,32}$/),
      }),
    )
    .nonempty(),
});

export type MetaSelectionInput = z.infer<typeof metaSelectionInputSchema>;
