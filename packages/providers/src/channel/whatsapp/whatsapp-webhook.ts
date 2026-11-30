import { z } from 'zod';

import type { ChannelReceipt, InboundMessage, InboundReferral } from '../channel-driver';

const deliverySchema = z.looseObject({
  object: z.literal('whatsapp_business_account'),
  entry: z.array(
    z.looseObject({ changes: z.array(z.looseObject({ field: z.string() })).default([]) }),
  ),
});

// A click-to-WhatsApp ad or post sends its id, headline and picture with the first message.
const referralSchema = z.object({
  source_type: z.enum(['ad', 'post']),
  source_id: z.string().min(1).max(64),
  headline: z.string().min(1).max(200).optional(),
  image_url: z
    .url({ protocol: /^https$/ })
    .max(2000)
    .optional(),
});

const messageSchema = z.looseObject({
  id: z.string().min(1),
  from: z.string().regex(/^\d{5,20}$/),
  timestamp: z.coerce.number().int().nonnegative().max(8.64e12),
  type: z.string(),
  text: z.object({ body: z.string() }).optional(),
  button: z.object({ text: z.string() }).optional(),
  interactive: z
    .object({
      button_reply: z.object({ title: z.string() }).optional(),
      list_reply: z.object({ title: z.string() }).optional(),
    })
    .optional(),
  referral: referralSchema.optional(),
});

const messagesChangeSchema = z.object({
  field: z.literal('messages'),
  value: z.object({
    metadata: z.object({ phone_number_id: z.string().min(1) }),
    messages: z.array(z.unknown()).default([]),
  }),
});

type WhatsAppMessage = z.infer<typeof messageSchema>;

// Pictures, voice notes and files need a second lookup to get a link, so they come with sending.
function textOf(message: WhatsAppMessage): string | null {
  const candidates: Record<string, string | undefined> = {
    text: message.text?.body,
    button: message.button?.text,
    interactive: message.interactive?.button_reply?.title ?? message.interactive?.list_reply?.title,
  };
  const text = candidates[message.type];
  return text?.trim() ? text : null;
}

function referralOf(message: WhatsAppMessage): InboundReferral | null {
  const source = message.referral;
  if (!source) return null;
  return {
    adId: source.source_type === 'ad' ? source.source_id : null,
    postId: source.source_type === 'post' ? source.source_id : null,
    title: source.headline ?? null,
    photoUrl: source.image_url ?? null,
  };
}

export function parseWhatsAppMessages(payload: unknown): InboundMessage[] {
  const delivery = deliverySchema.safeParse(payload).data;
  if (!delivery) return [];
  return delivery.entry.flatMap((entry) =>
    entry.changes.flatMap((rawChange) => {
      const change = messagesChangeSchema.safeParse(rawChange).data;
      if (!change) return [];
      return change.value.messages.flatMap((rawMessage) => {
        const message = messageSchema.safeParse(rawMessage).data;
        const text = message && textOf(message);
        if (!message || !text) return [];
        return [
          {
            channel: 'whatsapp' as const,
            accountExternalId: change.value.metadata.phone_number_id,
            externalConversationId: message.from,
            externalMessageId: message.id,
            senderExternalId: message.from,
            text,
            attachments: [],
            referral: referralOf(message),
            sentAt: new Date(message.timestamp * 1000),
          },
        ];
      });
    }),
  );
}

const statusSchema = z.looseObject({
  id: z.string().min(1),
  status: z.string(),
  timestamp: z.coerce.number().int().nonnegative().max(8.64e12),
  recipient_id: z.string().regex(/^\d{5,20}$/),
});

const statusesChangeSchema = z.object({
  field: z.literal('messages'),
  value: z.object({
    metadata: z.object({ phone_number_id: z.string().min(1) }),
    statuses: z.array(z.unknown()).default([]),
  }),
});

// Only delivered and read are kept: a send is recorded when Meta accepts it, and a failure is
// answered by the send itself.
export function parseWhatsAppReceipts(payload: unknown): ChannelReceipt[] {
  const delivery = deliverySchema.safeParse(payload).data;
  if (!delivery) return [];
  return delivery.entry.flatMap((entry) =>
    entry.changes.flatMap((rawChange) => {
      const change = statusesChangeSchema.safeParse(rawChange).data;
      if (!change) return [];
      return change.value.statuses.flatMap((rawStatus) => {
        const status = statusSchema.safeParse(rawStatus).data;
        if (!status || (status.status !== 'delivered' && status.status !== 'read')) return [];
        return [
          {
            channel: 'whatsapp' as const,
            kind: status.status,
            accountExternalId: change.value.metadata.phone_number_id,
            recipientExternalId: status.recipient_id,
            externalMessageIds: [status.id],
            occurredAt: new Date(status.timestamp * 1000),
          },
        ];
      });
    }),
  );
}
