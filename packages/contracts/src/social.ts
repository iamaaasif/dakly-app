import { z } from 'zod';

import { productPhotoUploadSchema } from './products';

export const postKinds = ['post', 'story'] as const;
export const postTargetStatuses = [
  'draft',
  'waiting_approval',
  'scheduled',
  'publishing',
  'published',
  'failed',
  'cancelled',
] as const;

export const contentKinds = [
  'facebook_post',
  'instagram_caption',
  'whatsapp',
  'sms',
  'product_description',
] as const;
// Networks Dakly does not post to yet; a shop can ask to hear when one arrives.
export const upcomingSocialPlatforms = ['tiktok'] as const;
export const platformInterestParamsSchema = z.strictObject({
  platform: z.enum(upcomingSocialPlatforms),
});
export type PlatformInterests = { platforms: (typeof upcomingSocialPlatforms)[number][] };
export const contentLanguages = ['bn', 'en', 'banglish'] as const;

export const savedContentSchema = z
  .strictObject({
    kind: z.enum(contentKinds),
    language: z.enum(contentLanguages),
    body: z.string().min(1).max(20_000),
    createdByUserId: z.uuid(),
    isAiWritten: z.boolean(),
    aiRunId: z.uuid().nullable(),
  })
  .refine(
    (content) => content.isAiWritten || content.aiRunId === null,
    'A model run requires AI provenance',
  );

export const postingSlotsSchema = z
  .array(
    z.strictObject({
      weekday: z.number().int().min(0).max(6),
      time: z.iso.time({ precision: -1 }),
    }),
  )
  .refine(
    (slots) =>
      new Set(slots.map(({ weekday, time }) => `${weekday}-${time}`)).size === slots.length,
    'Use each time once on a day',
  );
export type PostingSlot = z.infer<typeof postingSlotsSchema>[number];
// Orders when the shop has enough recent orders to show busy hours, otherwise the standard times.
export type RecommendedPostingSlots = { slots: PostingSlot[]; basis: 'orders' | 'default' };

export const postTypes = [
  'winter_sale',
  'eid_offer',
  'flash_sale',
  'new_arrival',
  'back_in_stock',
  'announcement',
] as const;
// Only these types ask how much is off.
export const discountPostTypes = ['winter_sale', 'eid_offer', 'flash_sale'] as const;
export const discountPercents = [10, 15, 20, 25, 30] as const;
export const postLanguages = ['bangla', 'english', 'banglish'] as const;
export const postDescriptionMaxLength = 300;

const postIdSchema = z.uuid().transform((id) => id.toLowerCase());
const postText = z.string().refine((value) => !value.includes('\0'), 'Remove null characters');

export const postTargetCaptionSchema = z.strictObject({
  channelConnectionId: postIdSchema,
  // Null uses the common caption; empty text intentionally removes it for this account.
  captionOverride: postText.max(20_000).nullable(),
});

// What the shop owner told the wizard on step 1, kept so a draft reopens as it was left.
export const postBriefSchema = z
  .strictObject({
    postType: z.enum(postTypes),
    discountPercent: z.number().int().min(1).max(90).nullable(),
    productId: postIdSchema.nullable(),
    language: z.enum(postLanguages),
    description: postText.max(postDescriptionMaxLength),
  })
  // The writer states a discount as fact, so one may only be set for a type that asks for it.
  .refine(
    ({ postType, discountPercent }) =>
      discountPercent === null || discountPostTypes.some((type) => type === postType),
    { path: ['discountPercent'], message: 'Only a sale type can have a discount' },
  );

const postDraftSchema = z.strictObject({
  kind: z.enum(postKinds),
  caption: postText.max(20_000).nullable(),
  mediaFileIds: z.array(postIdSchema).max(10),
  instagramPhotoPositions: z
    .record(postIdSchema, z.number().int().min(0).max(100))
    .refine((positions) => Object.keys(positions).length <= 10)
    .optional(),
  linkUrl: postText
    .max(2_048)
    .pipe(z.url({ protocol: /^https?$/ }))
    .nullable(),
  firstComment: postText.max(2_200).nullable(),
  isAiWritten: z.boolean(),
  brief: postBriefSchema.nullable(),
  targets: z.array(postTargetCaptionSchema).max(100),
});

function hasUniqueTargets(input: { targets?: z.infer<typeof postTargetCaptionSchema>[] }) {
  const targets = input.targets ?? [];
  return (
    new Set(targets.map(({ channelConnectionId }) => channelConnectionId)).size === targets.length
  );
}

const uniqueTargets = { path: ['targets'], message: 'Select each account once' };
export const createPostSchema = postDraftSchema
  .extend({
    kind: postDraftSchema.shape.kind.default('post'),
    caption: postDraftSchema.shape.caption.default(null),
    mediaFileIds: postDraftSchema.shape.mediaFileIds.default([]),
    linkUrl: postDraftSchema.shape.linkUrl.default(null),
    firstComment: postDraftSchema.shape.firstComment.default(null),
    isAiWritten: postDraftSchema.shape.isAiWritten.default(false),
    brief: postDraftSchema.shape.brief.default(null),
    targets: postDraftSchema.shape.targets.default([]),
  })
  .refine(hasUniqueTargets, uniqueTargets);

export const editPostSchema = postDraftSchema.partial().refine(hasUniqueTargets, uniqueTargets);

export const postIdempotencyKeySchema = z.string().trim().min(1).max(128);
export const postListQuerySchema = z.strictObject({
  cursor: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  drafts: z.enum(['mine', 'team']).optional(),
});

// A photo uploaded for a post has the same type and size limits as a product photo.
export const postPhotoUploadSchema = productPhotoUploadSchema;
export const confirmPostPhotoSchema = postPhotoUploadSchema.extend({ fileId: postIdSchema });
export type PostPhotoUploadInput = z.infer<typeof postPhotoUploadSchema>;
export type ConfirmPostPhotoInput = z.infer<typeof confirmPostPhotoSchema>;
export type PostPhotoUploadResponse = { fileId: string; uploadUrl: string };
export type PostPhotoResponse = { id: string; url: string };

export const photoToolsShapes = ['square', 'story'] as const;
export const photoToolsSchema = z.strictObject({
  photoId: postIdSchema,
  shape: z.enum(photoToolsShapes),
  removeBackground: z.boolean(),
  logoFileId: postIdSchema.optional(),
  priceProductId: z.uuid().optional(),
});
export type PhotoToolsInput = z.infer<typeof photoToolsSchema>;
export type PhotoToolsAvailability = { enabled: boolean };

export type PostBrief = z.infer<typeof postBriefSchema>;
export type CreatePostInput = z.infer<typeof createPostSchema>;
export type EditPostInput = z.infer<typeof editPostSchema>;
export type PostListQuery = z.infer<typeof postListQuerySchema>;
export type PostResponse = Omit<CreatePostInput, 'targets'> & {
  id: string;
  photos: { id: string; url: string }[];
  // Populated by the post list. Null when attribution is unavailable for the post.
  attributedOrders?: number | null;
  createdByUserId: string | null;
  approvedByUserId: string | null;
  approvedAt: string | null;
  createdAt: string;
  updatedAt: string;
  targets: (z.infer<typeof postTargetCaptionSchema> & {
    id: string;
    status: (typeof postTargetStatuses)[number];
    scheduledFor: string | null;
    publishedAt: string | null;
    externalPostId: string | null;
    permalink: string | null;
    errorCode: string | null;
    errorMessage: string | null;
    // Null until the first insights pull after publishing.
    reach: number | null;
    reactions: number | null;
    comments: number | null;
    linkTaps: number | null;
  })[];
};
export type PostListResponse = { items: PostResponse[]; nextCursor: string | null };

const scheduledForSchema = z.iso
  .datetime({ offset: true })
  .transform((time) => new Date(time).toJSON())
  .pipe(z.iso.datetime());

export const schedulePostSchema = z.union([
  z.strictObject({ scheduledFor: scheduledForSchema }),
  z.strictObject({ nextSlot: z.literal(true) }),
]);

export const reschedulePostSchema = z.strictObject({ scheduledFor: scheduledForSchema });

export type SchedulePostInput = z.infer<typeof schedulePostSchema>;
export type ReschedulePostInput = z.infer<typeof reschedulePostSchema>;

export const postingSlotsQuerySchema = z.strictObject({ channelConnectionId: postIdSchema });
export const savePostingSlotsSchema = postingSlotsQuerySchema.extend({ slots: postingSlotsSchema });

export type PostingSlotsQuery = z.infer<typeof postingSlotsQuerySchema>;
export type SavePostingSlotsInput = z.infer<typeof savePostingSlotsSchema>;
export type PostingSlotsResponse = SavePostingSlotsInput & {
  timeZone: string;
  nextOpenTimes: string[];
};

export const scheduledPostTargetSchema = z.strictObject({
  storeId: z.uuid(),
  postTargetId: z.uuid(),
  scheduledFor: z.iso.datetime(),
});
export type ScheduledPostTarget = z.infer<typeof scheduledPostTargetSchema>;
