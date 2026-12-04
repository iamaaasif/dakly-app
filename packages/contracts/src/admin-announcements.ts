import { z } from 'zod';

const reason = z.string().trim().min(10).max(500);
const instant = z.iso.datetime({ offset: true });
const translation = z.strictObject({
  title: z.string().trim().min(1).max(120),
  body: z.string().trim().min(1).max(1000),
});
const audience = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('all') }),
  z.strictObject({ kind: z.literal('plan'), planId: z.uuid() }),
  z.strictObject({ kind: z.literal('shops'), storeIds: z.array(z.uuid()).nonempty().max(100) }),
]);

const content = z.strictObject({
  kind: z.enum(['announcement', 'maintenance']),
  display: z.enum(['banner', 'modal']),
  audience,
  bangla: translation,
  english: translation,
  startsAt: instant,
  endsAt: instant,
});

export const scheduleAnnouncementSchema = content.extend({ reason }).superRefine((input, ctx) => {
  if (Date.parse(input.endsAt) <= Date.parse(input.startsAt))
    ctx.addIssue({ code: 'custom', path: ['endsAt'], message: 'End time must follow start time' });
  if (input.kind === 'maintenance' && input.display !== 'banner')
    ctx.addIssue({ code: 'custom', path: ['display'], message: 'Maintenance uses a banner' });
});

export const cancelAnnouncementSchema = z.strictObject({ reason });
export const announcementsQuerySchema = z.strictObject({
  cursor: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

export const announcementSchema = content.extend({
  id: z.uuid(),
  createdAt: instant,
  cancelledAt: instant.nullable(),
});

export type ScheduleAnnouncementInput = z.infer<typeof scheduleAnnouncementSchema>;
export type AnnouncementsQuery = z.infer<typeof announcementsQuerySchema>;
export type Announcement = z.infer<typeof announcementSchema>;
export type AnnouncementsPage = { items: Announcement[]; nextCursor: string | null };

export type AnnouncementPlanChoices = { plans: { id: string; name: string }[] };
