import { z } from 'zod';

export const followUpQueueBuckets = ['today', 'overdue', 'upcoming'] as const;
export const followUpQueueQuerySchema = z.strictObject({
  bucket: z.enum(followUpQueueBuckets).default('today'),
  cursor: z
    .templateLiteral([z.union([z.iso.datetime(), z.literal('none')]), '|', z.uuid()])
    .optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});
export type FollowUpQueueQuery = z.infer<typeof followUpQueueQuerySchema>;
export type FollowUpQueueItem = {
  id: string;
  contactId: string;
  customerName: string | null;
  title: string;
  dueAt: string | null;
  assigneeName: string | null;
};
export type FollowUpQueuePage = {
  items: FollowUpQueueItem[];
  nextCursor: string | null;
  timeZone: string;
};
