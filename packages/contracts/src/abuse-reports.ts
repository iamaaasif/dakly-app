import { z } from 'zod';

import { abuseReportCategories, abuseReportSources, abuseReportStatuses } from './admin';
import { supportReasonSchema } from './support';

export const abuseReportListQuerySchema = z.strictObject({
  storeId: z.uuid().optional(),
  status: z.enum(abuseReportStatuses).optional(),
  source: z.enum(abuseReportSources).optional(),
  category: z.enum(abuseReportCategories).optional(),
  cursor: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export const fileAbuseReportSchema = z.strictObject({
  category: z.enum(abuseReportCategories),
  description: supportReasonSchema,
});

const confirmedResolution = {
  reason: supportReasonSchema,
  confirmed: z.literal(true, { error: 'Confirm the effect before saving' }),
};

export const resolveAbuseReportSchema = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('dismiss'), reason: supportReasonSchema }),
  z.strictObject({
    action: z.literal('warn'),
    message: supportReasonSchema,
    ...confirmedResolution,
  }),
  z.strictObject({ action: z.literal('pause_sending'), ...confirmedResolution }),
  z.strictObject({ action: z.literal('suspend'), ...confirmedResolution }),
]);

export type AbuseReportListQuery = z.infer<typeof abuseReportListQuerySchema>;
export type FileAbuseReportInput = z.infer<typeof fileAbuseReportSchema>;
export type ResolveAbuseReportInput = z.infer<typeof resolveAbuseReportSchema>;

export type AbuseReportResponse = {
  id: string;
  storeId: string;
  source: (typeof abuseReportSources)[number];
  category: (typeof abuseReportCategories)[number];
  status: (typeof abuseReportStatuses)[number];
  description: string;
  reportedByStaffId: string | null;
  handledByStaffId: string | null;
  resolution: string | null;
  resolvedAt: string | null;
  createdAt: string;
};

export type AbuseReportListResponse = { items: AbuseReportResponse[]; nextCursor: string | null };
