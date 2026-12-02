import { z } from 'zod';

import { type dataRequestKinds, dataRequestStatuses } from './platform';
import { supportReasonSchema } from './support';

export const createDataRequestSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('store_export') }),
  z.strictObject({ kind: z.literal('store_delete') }),
  z.strictObject({ kind: z.literal('contact_delete'), contactId: z.uuid() }),
]);
export type CreateDataRequestInput = z.infer<typeof createDataRequestSchema>;

export type DataRequest = {
  id: string;
  kind: (typeof dataRequestKinds)[number];
  status: (typeof dataRequestStatuses)[number];
  contactId: string | null;
  dueAt: string;
  createdAt: string;
  completedAt: string | null;
  note: string | null;
};
export type DataRequestsResponse = { requests: DataRequest[] };

export type AdminDataRequest = DataRequest & {
  storeId: string;
  storeName: string;
  handledByStaffId: string | null;
  identityEvidence: string | null;
  retentionException: string | null;
  completionProof: string | null;
};
export type AdminDataRequestsResponse = { requests: AdminDataRequest[] };

export const adminDataRequestQuerySchema = z.strictObject({
  status: z.enum(dataRequestStatuses).optional(),
});
export type AdminDataRequestQuery = z.infer<typeof adminDataRequestQuerySchema>;

// Claiming and rejecting only need the reason every staff write carries (ADM-R3).
export const dataRequestReasonSchema = z.strictObject({ reason: supportReasonSchema });
export type DataRequestReasonInput = z.infer<typeof dataRequestReasonSchema>;

// Completing records who was checked, what the law lets Dakly keep, and where the result went.
export const completeDataRequestSchema = z.strictObject({
  identityEvidence: z.string().trim().min(10).max(500),
  retentionException: z.string().trim().max(500).optional(),
  completionProof: z.string().trim().min(10).max(500),
  reason: supportReasonSchema,
  confirmed: z.literal(true, { error: 'Confirm the effect before saving' }),
});
export type CompleteDataRequestInput = z.infer<typeof completeDataRequestSchema>;
