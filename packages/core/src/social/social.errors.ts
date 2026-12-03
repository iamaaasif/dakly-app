import type { PostResponse } from '@dakly/contracts/social';
import { MetaPublishingError } from '@dakly/providers/social/meta-publishing-driver';

import { AppError, type ErrorCatalog } from '../platform/errors/app-error';

const errors = {
  POST_NOT_FOUND: { status: 404, message: 'Post not found' },
  POST_CONNECTION_NOT_FOUND: { status: 404, message: 'Connected account not found' },
  POST_APPROVAL_REQUIRED: {
    status: 403,
    message: 'An Owner, Admin or Marketer must approve this caption',
  },
  POST_CONTENT_REQUIRED: { status: 400, message: 'Add a caption, photo or link for this account' },
  POST_TARGET_REQUIRED: { status: 400, message: 'Select an account for this post' },
  POST_TIME_IN_PAST: { status: 400, message: 'Pick a time in the future' },
  POST_NO_SLOTS: { status: 409, message: 'Set a posting slot for this account' },
  POST_SLOT_TAKEN: { status: 409, message: 'An account already has a post at this time' },
  POST_MEDIA_NOT_FOUND: { status: 404, message: 'Photo not found' },
  POST_PHOTO_TOOLS_DISABLED: { status: 404, message: 'Photo tools are unavailable' },
  POST_PHOTO_TOOLS_INVALID: { status: 400, message: 'Choose a readable photo and logo' },
  POST_PHOTO_TOOLS_PRICE_UNAVAILABLE: {
    status: 409,
    message: 'Choose an available product with one price',
  },
  POST_MEDIA_UPLOAD_INVALID: {
    status: 400,
    message: 'The photo did not upload correctly. Choose it again.',
  },
  POST_MEDIA_ALREADY_ADDED: { status: 409, message: 'This photo was already added' },
  POST_NOT_SCHEDULED: { status: 409, message: 'Only scheduled posts can be moved' },
  POST_DRAFT_REQUIRED: { status: 409, message: 'Only drafts can be changed' },
  POST_INSTAGRAM_PHOTO_SIZE: { status: 400, message: 'Use Instagram photos of at most 8 MB' },
  POST_INSTAGRAM_PHOTO_DIMENSIONS: { status: 400, message: 'Use a smaller photo for Instagram' },
  POST_INSTAGRAM_PHOTO_FORMAT: { status: 400, message: 'Use JPEG photos for Instagram' },
  POST_STORE_INACTIVE: { status: 409, message: 'This store cannot publish posts' },
  POST_NOT_DUE: { status: 409, message: 'This post is not due yet' },
  POST_TOKEN_EXPIRED: { status: 409, message: 'Reconnect the account before posting' },
  POST_PROVIDER_REJECTED: { status: 502, message: 'Meta rejected the post' },
  POST_PUBLISH_WINDOW_ENDED: { status: 409, message: 'This post could not be published in time' },
  POST_PROVIDER_UNAVAILABLE: { status: 503, message: 'Meta is unavailable' },
  POST_PUBLISH_UNCONFIRMED: { status: 503, message: 'Check the account before posting again' },
  POST_CONTAINER_PROCESSING: { status: 503, message: 'Instagram is preparing the photo' },
  POST_COMMENT_UNCONFIRMED: { status: 502, message: 'Check the first comment on Instagram' },
  POST_PHOTOS_REQUIRED: { status: 400, message: 'Choose photos for this post' },
  POST_CAPTION_TOO_LONG: { status: 400, message: 'Use at most 2,200 characters on Instagram' },
  POST_TOO_MANY_HASHTAGS: { status: 400, message: 'Use at most 30 hashtags on Instagram' },
} as const satisfies ErrorCatalog;

export function socialError(code: keyof typeof errors) {
  return new AppError(code, errors[code]);
}

export function publishError(error: unknown, status: PostResponse['targets'][number]['status']) {
  if (status === 'publishing') return socialError('POST_PUBLISH_UNCONFIRMED');
  if (error instanceof AppError) return error;
  if (error instanceof MetaPublishingError && error.code === 'auth_error')
    return socialError('POST_TOKEN_EXPIRED');
  return socialError(
    error instanceof MetaPublishingError && error.code === 'rejected'
      ? 'POST_PROVIDER_REJECTED'
      : 'POST_PROVIDER_UNAVAILABLE',
  );
}
