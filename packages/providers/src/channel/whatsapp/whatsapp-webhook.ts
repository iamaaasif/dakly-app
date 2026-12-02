import { z } from 'zod';

import type {
  ChannelReceipt,
  InboundAttachment,
  InboundAttachmentKind,
  InboundMessage,
  InboundReferral,
  OwnerAppMessage,
} from '../channel-driver';
import { whatsAppMediaLookupUrl } from './whatsapp-media';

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

const mediaSchema = z.object({
  id: z.string().regex(/^\d{1,30}$/),
  caption: z.string().optional(),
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
  image: mediaSchema.optional(),
  audio: mediaSchema.optional(),
  video: mediaSchema.optional(),
  document: mediaSchema.optional(),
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

// A picture, video or file may carry a caption; it is the customer's text.
function textOf(message: WhatsAppMessage): string | null {
  const candidates: Record<string, string | undefined> = {
    text: message.text?.body,
    button: message.button?.text,
    interactive: interactiveTitle(message),
    image: message.image?.caption,
    video: message.video?.caption,
    document: message.document?.caption,
  };
  const text = candidates[message.type];
  return text?.trim() ? text : null;
}

function interactiveTitle({ interactive }: WhatsAppMessage): string | undefined {
  return interactive?.button_reply?.title ?? interactive?.list_reply?.title;
}

function attachmentsOf(message: WhatsAppMessage): InboundAttachment[] {
  const byType: Record<string, [InboundAttachmentKind, { id: string } | undefined]> = {
    image: ['image', message.image],
    audio: ['voice', message.audio],
    video: ['video', message.video],
    document: ['file', message.document],
  };
  const [kind, media] = byType[message.type] ?? [];
  return kind && media ? [{ kind, url: whatsAppMediaLookupUrl(media.id) }] : [];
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
        if (!message) return [];
        const text = textOf(message);
        const attachments = attachmentsOf(message);
        if (!text && attachments.length === 0) return [];
        return [
          {
            channel: 'whatsapp' as const,
            accountExternalId: change.value.metadata.phone_number_id,
            externalConversationId: message.from,
            externalMessageId: message.id,
            senderExternalId: message.from,
            text,
            attachments,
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
  errors: z.array(z.looseObject({ code: z.number().int() })).optional(),
});

const statusesChangeSchema = z.object({
  field: z.literal('messages'),
  value: z.object({
    metadata: z.object({ phone_number_id: z.string().min(1) }),
    statuses: z.array(z.unknown()).default([]),
  }),
});

// A send is recorded when Meta accepts it, so only delivered, read and failed are kept. A failed
// status without an error code says nothing useful and is dropped.
export function parseWhatsAppReceipts(payload: unknown): ChannelReceipt[] {
  const delivery = deliverySchema.safeParse(payload).data;
  if (!delivery) return [];
  return delivery.entry.flatMap((entry) =>
    entry.changes.flatMap((rawChange) => {
      const change = statusesChangeSchema.safeParse(rawChange).data;
      if (!change) return [];
      return change.value.statuses.flatMap((rawStatus): ChannelReceipt[] => {
        const status = statusSchema.safeParse(rawStatus).data;
        if (!status) return [];
        const base = {
          channel: 'whatsapp' as const,
          accountExternalId: change.value.metadata.phone_number_id,
          recipientExternalId: status.recipient_id,
          externalMessageIds: [status.id],
          occurredAt: new Date(status.timestamp * 1000),
        };
        const failureCode = status.errors?.[0]?.code;
        if (status.status === 'failed')
          return failureCode ? [{ ...base, kind: 'failed' as const, failureCode }] : [];
        if (status.status !== 'delivered' && status.status !== 'read') return [];
        return [{ ...base, kind: status.status }];
      });
    }),
  );
}

const echoSchema = z.looseObject({
  id: z.string().min(1),
  to: z.string().regex(/^\d{5,20}$/),
  timestamp: z.coerce.number().int().nonnegative().max(8.64e12),
  type: z.string(),
  text: z.object({ body: z.string() }).optional(),
});

const echoesChangeSchema = z.object({
  field: z.literal('smb_message_echoes'),
  value: z.object({
    metadata: z.object({ phone_number_id: z.string().min(1) }),
    message_echoes: z.array(z.unknown()).default([]),
  }),
});

// With coexistence, what the owner types in the WhatsApp Business app arrives as an echo.
export function parseWhatsAppOwnerMessages(payload: unknown): OwnerAppMessage[] {
  const delivery = deliverySchema.safeParse(payload).data;
  if (!delivery) return [];
  return delivery.entry.flatMap((entry) =>
    entry.changes.flatMap((rawChange) => {
      const change = echoesChangeSchema.safeParse(rawChange).data;
      if (!change) return [];
      return change.value.message_echoes.flatMap((rawEcho) => {
        const echo = echoSchema.safeParse(rawEcho).data;
        if (!echo) return [];
        const body = echo.type === 'text' ? echo.text?.body.trim() : undefined;
        return [
          {
            channel: 'whatsapp' as const,
            accountExternalId: change.value.metadata.phone_number_id,
            recipientExternalId: echo.to,
            externalMessageId: echo.id,
            text: body || null,
            sentAt: new Date(echo.timestamp * 1000),
          },
        ];
      });
    }),
  );
}
