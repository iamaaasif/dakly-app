import { z } from 'zod';

import type { WhatsAppTemplateEvent } from '../channel-driver';

const statusEvents = {
  APPROVED: 'approved',
  REJECTED: 'rejected',
  PAUSED: 'paused',
  DISABLED: 'disabled',
  PENDING: 'pending',
  IN_APPEAL: 'pending',
  REINSTATED: 'approved',
  FLAGGED: 'approved',
} as const;
const qualityScores = { GREEN: 'green', YELLOW: 'yellow', RED: 'red', UNKNOWN: 'unknown' } as const;

const deliverySchema = z.looseObject({
  object: z.literal('whatsapp_business_account'),
  entry: z.array(z.looseObject({ id: z.string().min(1), changes: z.array(z.unknown()) })),
});
const changeSchema = z.discriminatedUnion('field', [
  z.object({
    field: z.literal('message_template_status_update'),
    value: z.looseObject({
      event: z.string(),
      message_template_id: z.coerce.string().min(1),
      reason: z.string().nullish(),
    }),
  }),
  z.object({
    field: z.literal('message_template_quality_update'),
    value: z.looseObject({
      new_quality_score: z.string(),
      message_template_id: z.coerce.string().min(1),
    }),
  }),
]);

// Meta tells the business account when a template is reviewed, paused or re-rated.
export function parseWhatsAppTemplateEvents(payload: unknown): WhatsAppTemplateEvent[] {
  const delivery = deliverySchema.safeParse(payload).data;
  if (!delivery) return [];
  return delivery.entry.flatMap((entry) =>
    entry.changes.flatMap((rawChange): WhatsAppTemplateEvent[] => {
      const change = changeSchema.safeParse(rawChange).data;
      if (!change) return [];
      const base = {
        accountExternalId: entry.id,
        externalTemplateId: change.value.message_template_id,
      };
      if (change.field === 'message_template_quality_update') {
        const qualityRating =
          qualityScores[change.value.new_quality_score as keyof typeof qualityScores];
        return qualityRating ? [{ ...base, qualityRating }] : [];
      }
      const status = statusEvents[change.value.event as keyof typeof statusEvents];
      if (!status) return [];
      const reason =
        change.value.reason && change.value.reason !== 'NONE' ? change.value.reason : null;
      return [{ ...base, status, rejectionReason: status === 'rejected' ? reason : null }];
    }),
  );
}
