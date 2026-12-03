import { z } from 'zod';

import type { taskStatuses } from './platform';

export const followUpPageSchema = z.strictObject({
  cursor: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});
export type FollowUpPageQuery = z.infer<typeof followUpPageSchema>;

export const createFollowUpSchema = z.strictObject({
  title: z.string().trim().min(1).max(200),
  dueAt: z.iso.datetime(),
  assigneeUserId: z.uuid().nullable(),
});

export const changeFollowUpSchema = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('complete') }),
  z.strictObject({ action: z.literal('assign'), assigneeUserId: z.uuid().nullable() }),
  z.strictObject({ action: z.literal('snooze'), dueAt: z.iso.datetime() }),
]);

export type CreateFollowUp = z.infer<typeof createFollowUpSchema>;
export type ChangeFollowUp = z.infer<typeof changeFollowUpSchema>;
export type FollowUpAssignee = { userId: string; name: string };
export type FollowUp = {
  id: string;
  title: string;
  status: (typeof taskStatuses)[number];
  dueAt: string | null;
  doneAt: string | null;
  assigneeUserId: string | null;
  assigneeName: string | null;
};
export type FollowUpPage = { items: FollowUp[]; nextCursor: string | null };
