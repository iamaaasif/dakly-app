import type { ProductCarousel } from '@dakly/contracts/product-card';

import { hashToken } from '../platform/crypto/token-hash';
import type { SendCategory } from '../sending/send-policy.service';

export function outboundIdempotencyKey(operationKey: string): string {
  return `outbound:${hashToken(operationKey).toString('hex')}`;
}

export type OutgoingChannelMessage = {
  channel: 'messenger' | 'instagram' | 'whatsapp' | 'website';
  contactId: string;
  connectionId: string;
  identityId: string;
  category: Extract<SendCategory, 'staff_reply' | 'transactional' | 'marketing'>;
  content: string;
  operationKey: string;
  // A stored photo sent before the text, such as a product photo chosen by the AI.
  image?: { objectKey: string; contentType: string; sizeBytes: number };
  // Sent as a Meta template when the channel takes one; content is the same facts as text.
  card?: ProductCarousel;
  // Sent instead of text when a WhatsApp chat's 24-hour window is closed; content is its words.
  template?: {
    templateId: string;
    name: string;
    language: string;
    parameters: string[];
    headerImageUrl?: string;
  };
  // Which tool results the AI reply came from, saved on the message for staff review.
  aiSources?: { tool: string; refs: string[] }[];
  actor: { kind: 'user'; userId: string } | { kind: 'ai'; aiRunId: string } | { kind: 'system' };
};

export type OutgoingMessage = {
  channel: 'sms';
  contactId: string;
  body: string;
  operationKey: string;
  destination?: string | null;
  originatedAt?: Date;
};

export type PreparedSmsSender = { storeId: string; name: string | undefined };
export type PreparedSms = {
  storeId: string;
  contactId: string;
  to: string | null;
  sender: string | undefined;
};

export type SentMessage = { providerMessageId: string; parts: number; credits: number };
