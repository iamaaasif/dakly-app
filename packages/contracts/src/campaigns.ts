import { z } from 'zod';

import { calendarDate } from './calendar-date';
import { bdMobileSchema } from './phone';
import { searchText } from './search-text';

export const campaignChannels = ['whatsapp', 'sms', 'messenger'] as const;
export const messageCategories = ['marketing', 'utility', 'authentication'] as const;
export const campaignStatuses = [
  'draft',
  'waiting_approval',
  'approving',
  'scheduled',
  'sending',
  'paused',
  'sent',
  'cancelled',
  'failed',
] as const;
// The refusals an approval can end with once its job has started; each is an error code of the
// campaigns feature.
export const campaignApprovalFailureCodes = [
  'WALLET_BALANCE_TOO_LOW',
  'CAMPAIGN_NO_RECIPIENTS',
  'CAMPAIGN_SEND_TIME_PASSED',
  'SEGMENT_NOT_FOUND',
] as const;
export const campaignPauseReasons = [
  'manual',
  'balance',
  'whatsapp_quality',
  'template_rejected',
  'provider_error',
] as const;
export type CampaignPauseReason = (typeof campaignPauseReasons)[number];
export const recipientStatuses = [
  'skipped',
  'queued',
  'sending',
  'sent',
  'delivered',
  'read',
  'failed',
  'cancelled',
] as const;
// A draft made from a finished campaign takes its audience from that campaign's recipients:
// delivered but never read, or tapped but never ordered.
export const campaignSourceOutcomes = ['resend_unread', 'follow_up_unordered'] as const;
export const recipientSkipReasons = [
  'no_consent',
  'not_customer',
  'blocked',
  'no_address',
  'over_plan_limit',
  'frequency_cap',
  'window_closed',
  'meta_user_limit',
  'do_not_call',
  'daily_reach_limit',
  'no_credits',
] as const;
export const templateStatuses = [
  'draft',
  'pending',
  'approved',
  'rejected',
  'paused',
  'disabled',
] as const;
export const trackedLinkKinds = ['redirect', 'sms_opt_out'] as const;
export type TrackedLinkKind = (typeof trackedLinkKinds)[number];
export const trackedLinkSourceTypes = ['campaign', 'automation', 'post', 'chat', 'order'] as const;
export type TrackedLinkSourceType = (typeof trackedLinkSourceTypes)[number];

// Eight base62 characters: about 47 bits, short enough for an SMS and too many to guess.
export const trackedLinkCodeSchema = z.string().regex(/^[0-9A-Za-z]{8}$/);

// Validate a sendable frozen destination; skipped no-address recipients have no route.
export const campaignRecipientRouteSchema = z.discriminatedUnion('channel', [
  z.strictObject({
    channel: z.literal('sms'),
    channelConnectionId: z.null(),
    contactIdentityId: z.null(),
    destinationAddress: bdMobileSchema,
  }),
  z.strictObject({
    channel: z.literal('messenger'),
    channelConnectionId: z.uuid(),
    contactIdentityId: z.uuid(),
    destinationAddress: z.string().min(1).max(256),
  }),
  z.strictObject({
    channel: z.literal('whatsapp'),
    channelConnectionId: z.uuid(),
    contactIdentityId: z.uuid(),
    destinationAddress: z.string().min(1).max(256),
  }),
]);
export const whatsappQualityRatings = ['green', 'yellow', 'red', 'unknown'] as const;

// Builder step 0 in feature 09.
export const campaignGoals = [
  'win_back',
  'repeat_purchase',
  'new_collection',
  'vip_offer',
  'discount',
  'clearance',
  'best_sellers',
  'welcome',
  'seasonal',
  'from_scratch',
] as const;

// A draft is saved on every builder step, so the text may still be empty.
export const smsCampaignContentSchema = z.strictObject({ text: z.string().trim().max(1000) });
// Messenger's button template allows 640 characters of text, 20 per button title and 3 buttons.
// A button sends a postback; the sender writes its payload (CAMP-7).
export const messengerCampaignContentSchema = z.strictObject({
  text: z.string().trim().max(640),
  imageUrl: z
    .url({ protocol: /^https$/ })
    .max(2000)
    .nullable(),
  buttons: z.array(z.strictObject({ title: z.string().trim().min(1).max(20) })).max(3),
});
// One value for each {{n}} in the template's body, in order. A first name falls back to the
// owner's word when the contact has no name. A draft may hold fewer than the template needs.
export const whatsappCampaignVariableSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('first_name'), fallback: z.string().trim().min(1).max(40) }),
  z.strictObject({ kind: z.literal('text'), text: z.string().trim().min(1).max(200) }),
]);
export const whatsappCampaignContentSchema = z.strictObject({
  variables: z.array(whatsappCampaignVariableSchema).max(20),
  // The picture of a template with an image header, at an https link the shop hosts.
  imageUrl: z
    .url({ protocol: /^https$/ })
    .max(2000)
    .optional(),
});
const segmentIdsSchema = z
  .array(z.uuid())
  .max(10)
  .refine((ids) => new Set(ids).size === ids.length, 'Choose each segment once');

// Customers who ordered within this many days are left out when the owner asks for it.
export const maxSkipRecentBuyerDays = 90;
const skipRecentBuyerDaysSchema = z.number().int().min(1).max(maxSkipRecentBuyerDays).nullable();

// Who a draft reaches, as the builder's audience step edits it: every customer, or the segments
// picked, less the segments left out and, when set, customers who ordered recently.
export const campaignAudienceSchema = z.object({
  audienceAll: z.boolean(),
  includeSegmentIds: segmentIdsSchema,
  excludeSegmentIds: segmentIdsSchema,
  skipRecentBuyerDays: skipRecentBuyerDaysSchema,
});

const campaignDraftShape = {
  name: z.string().trim().min(1).max(100),
  goal: z.enum(campaignGoals).nullable(),
  ...campaignAudienceSchema.shape,
  // Null sends on approval.
  scheduledFor: z.iso.datetime().nullable(),
};
const newDraftShape = {
  ...campaignDraftShape,
  goal: campaignDraftShape.goal.default(null),
  audienceAll: campaignAudienceSchema.shape.audienceAll.default(false),
  includeSegmentIds: segmentIdsSchema.default([]),
  excludeSegmentIds: segmentIdsSchema.default([]),
  skipRecentBuyerDays: skipRecentBuyerDaysSchema.default(null),
  scheduledFor: campaignDraftShape.scheduledFor.default(null),
};

// The name and goal every builder starts with, before the channel is chosen.
export const campaignDetailsSchema = z.object({
  name: newDraftShape.name,
  goal: newDraftShape.goal,
});

export const createCampaignSchema = z.discriminatedUnion('channel', [
  z.strictObject({
    ...newDraftShape,
    channel: z.literal('sms'),
    content: smsCampaignContentSchema.default({ text: '' }),
  }),
  z.strictObject({
    ...newDraftShape,
    channel: z.literal('messenger'),
    // The Facebook Page the message goes out from; its identities and windows decide who gets it.
    channelConnectionId: z.uuid(),
    content: messengerCampaignContentSchema.default({ text: '', imageUrl: null, buttons: [] }),
  }),
  z.strictObject({
    ...newDraftShape,
    channel: z.literal('whatsapp'),
    // The template is chosen on the Templates step, so a draft can start without one.
    whatsappTemplateId: z.uuid().nullable().default(null),
    content: whatsappCampaignContentSchema.default({ variables: [] }),
  }),
]);
// The content must fit the campaign's channel; the service checks that, as the channel is not
// part of a change.
export const changeCampaignSchema = z
  .strictObject({
    ...campaignDraftShape,
    content: z.union([
      smsCampaignContentSchema,
      messengerCampaignContentSchema,
      whatsappCampaignContentSchema,
    ]),
    channelConnectionId: z.uuid(),
    whatsappTemplateId: z.uuid().nullable(),
  })
  .partial()
  .refine(
    (input) => Object.values(input).some((value) => value !== undefined),
    'Nothing to change',
  );
// The audience step asks how many people a pick of segments would reach before it is saved, so
// the estimate can read segment lists in the query instead of the draft's own.
const segmentIdsQuery = z
  .string()
  .transform((value) => (value ? value.split(',') : []))
  .pipe(segmentIdsSchema);
export const campaignEstimateQuerySchema = z
  .strictObject({
    audienceAll: z
      .enum(['true', 'false'])
      .transform((value) => value === 'true')
      .optional(),
    includeSegmentIds: segmentIdsQuery.optional(),
    excludeSegmentIds: segmentIdsQuery.optional(),
    // An empty value is no skip.
    skipRecentBuyerDays: z
      .string()
      .transform((value) => (value ? Number(value) : null))
      .pipe(skipRecentBuyerDaysSchema)
      .optional(),
  })
  .refine(
    ({ includeSegmentIds = [], excludeSegmentIds = [] }) =>
      includeSegmentIds.every((id) => !excludeSegmentIds.includes(id)),
    { path: ['excludeSegmentIds'], message: 'A segment cannot be both sent to and left out' },
  );
export const campaignListQuerySchema = z
  .strictObject({
    cursor: z.uuid().optional(),
    limit: z.coerce.number().int().min(1).max(100).default(50),
    search: searchText.max(100).optional(),
    status: z.enum(campaignStatuses).optional(),
    channel: z.enum(campaignChannels).optional(),
    createdFrom: calendarDate.optional(),
    createdThrough: calendarDate.optional(),
  })
  .refine(
    ({ createdFrom, createdThrough }) =>
      !createdFrom || !createdThrough || createdFrom <= createdThrough,
    { path: ['createdThrough'], message: 'End date must be on or after the start date' },
  );

// The tab counts follow the search and the channel, never the status.
export const campaignStatusCountsQuerySchema = z.strictObject({
  search: searchText.max(100).optional(),
  channel: z.enum(campaignChannels).optional(),
});

export const campaignRecommendedTimeQuerySchema = z.strictObject({
  channel: z.enum(campaignChannels),
});

export const campaignOutcomes = [
  'ordered',
  'tapped',
  'read',
  'delivered',
  'failed',
  'opted_out',
] as const;
export const campaignCustomersQuerySchema = z.strictObject({
  outcome: z.enum(campaignOutcomes),
  cursor: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

export type CampaignSourceOutcome = (typeof campaignSourceOutcomes)[number];
export type CampaignChannel = (typeof campaignChannels)[number];
export type CampaignGoal = (typeof campaignGoals)[number];
export type CampaignStatus = (typeof campaignStatuses)[number];
export type CampaignApprovalFailureCode = (typeof campaignApprovalFailureCodes)[number];
export type SmsCampaignContent = z.infer<typeof smsCampaignContentSchema>;
export type MessengerCampaignContent = z.infer<typeof messengerCampaignContentSchema>;
export type WhatsappCampaignContent = z.infer<typeof whatsappCampaignContentSchema>;
export type WhatsappCampaignVariable = z.infer<typeof whatsappCampaignVariableSchema>;
export type CampaignContent =
  SmsCampaignContent | MessengerCampaignContent | WhatsappCampaignContent;
export type CreateCampaignInput = z.infer<typeof createCampaignSchema>;
export type ChangeCampaignInput = z.infer<typeof changeCampaignSchema>;
export type CampaignEstimateQuery = z.infer<typeof campaignEstimateQuerySchema>;
export type CampaignListQuery = z.infer<typeof campaignListQuerySchema>;
export type CampaignStatusCountsQuery = z.infer<typeof campaignStatusCountsQuerySchema>;
export type CampaignStatusCountsResponse = Record<CampaignStatus | 'all', number>;
export type CampaignRecommendedTimeQuery = z.infer<typeof campaignRecommendedTimeQuerySchema>;
// The next hour in which this shop's customers got or read past campaigns most, from its own
// history. Null when there is too little history to say.
export type CampaignRecommendedTimeResponse = {
  scheduledFor: string | null;
  basis: 'read' | 'delivered' | null;
};
export type CampaignResponse = {
  id: string;
  name: string;
  goal: CampaignGoal | null;
  channel: CampaignChannel;
  content: CampaignContent;
  // The Facebook Page of a Messenger campaign; null for SMS.
  channelConnectionId: string | null;
  // The approved template of a WhatsApp campaign; null for other channels and for a new draft.
  whatsappTemplateId: string | null;
  audienceAll: boolean;
  includeSegmentIds: string[];
  excludeSegmentIds: string[];
  skipRecentBuyerDays: number | null;
  // Set when the audience comes from a finished campaign instead of segments.
  source: { campaignId: string; outcome: CampaignSourceOutcome } | null;
  scheduledFor: string | null;
  status: CampaignStatus;
  // Why a paused campaign stopped; null in every other status.
  pauseReason: CampaignPauseReason | null;
  // Set while the status is approving. The total is an upper bound: segments can overlap and
  // exclusions apply, so it can be higher than the final recipient count.
  approval: { checked: number; estimatedTotal: number } | null;
  approvalFailureCode: CampaignApprovalFailureCode | null;
  startedAt: string | null;
  finishedAt: string | null;
  counts: CampaignCounts;
  attribution?: { orders: string; revenuePoisha: string };
  // The last member who changed the campaign; null if no member has. Only the list fills it.
  updatedByName?: string | null;
  createdAt: string;
  updatedAt: string;
};
// Sent includes delivered and read. Delivered includes read.
export type CampaignCounts = {
  recipients: number;
  skipped: number;
  sent: number;
  delivered: number;
  read: number;
  tapped: number;
  failed: number;
  countedAt: string | null;
};
export type CampaignOutcome = (typeof campaignOutcomes)[number];
export type CampaignCustomersQuery = z.infer<typeof campaignCustomersQuerySchema>;
// One row per person for an outcome. `at` is when it happened; an order also carries its value.
export type CampaignCustomerResponse = {
  contactId: string;
  name: string | null;
  at: string | null;
  orderValuePoisha: string | null;
};
export type CampaignCustomersResponse = {
  items: CampaignCustomerResponse[];
  nextCursor: string | null;
};
// Money is integer poisha as strings. returnPerTaka is whole ৳ earned per ৳1 spent, rounded as the
// Analytics pages do, and null while nothing has been spent.
export type CampaignResultsResponse = {
  costPoisha: string;
  returnPerTaka: number | null;
  // The shop's attribution window; orders placed until it ends can still count.
  attributionWindowDays: number;
  // Null until the campaign has finished sending.
  resultsFinalAt: string | null;
  failureReasons: { code: string; count: number }[];
  // Failed people on another channel who agreed to SMS and have a phone.
  smsFallbackCount: number;
  optedOutCount: number;
};
export type CampaignListResponse = { items: CampaignResponse[]; nextCursor: string | null };
// People who agreed to hear from the shop on each channel, before any audience is picked. It is
// what the channel cards show; the estimate of a saved draft still applies the send checks.
export type CampaignChannelReachResponse = Record<
  'whatsapp' | 'sms' | 'messenger' | 'instagram',
  number
>;
// SMS is counted in credits, one per part, and has no poisha rate yet, so costPoisha is 0.
// The estimate reads at most 20,000 contacts; isComplete is false when the audience is larger, so
// the counts are a floor. Approval checks the whole audience.
export type CampaignEstimateResponse = {
  isComplete: boolean;
  audienceCount: number;
  skippedByReason: Partial<Record<(typeof recipientSkipReasons)[number], number>>;
  recipientsCount: number;
  smsParts: number;
  smsCredits: number;
  costPoisha: number;
};
