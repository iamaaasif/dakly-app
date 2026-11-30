import { AppError } from '../platform/errors/app-error';

const errors = {
  POST_PICTURE_NO_PHOTO: { status: 409, message: 'Add a photo to this product first' },
  POST_PICTURE_PHOTO_UNREADABLE: { status: 409, message: 'This product photo could not be read' },
  POST_PICTURE_CUTOUT_FAILED: {
    status: 409,
    message:
      'The product could not be told apart from its photo background. Use a photo of the product alone.',
  },
  POST_PICTURE_CREDITS_UNAVAILABLE: { status: 409, message: 'There are not enough AI credits' },
  POST_PICTURE_REJECTED: {
    status: 502,
    message: 'The picture did not pass the checks. Try again.',
  },
  POST_PICTURE_TIMEOUT: { status: 504, message: 'The picture took too long. Try again.' },
  POST_PICTURE_UNAVAILABLE: { status: 503, message: 'AI pictures are unavailable' },
} as const;

export function postPictureError(code: keyof typeof errors): AppError {
  return new AppError(code, errors[code]);
}

export function postPictureFailure(code: string): AppError {
  switch (code) {
    case 'USAGE_ALLOWANCE_EXCEEDED':
      return postPictureError('POST_PICTURE_CREDITS_UNAVAILABLE');
    case 'LLM_TIMEOUT':
    case 'LLM_ABORTED':
      return postPictureError('POST_PICTURE_TIMEOUT');
    default:
      return postPictureError('POST_PICTURE_UNAVAILABLE');
  }
}
