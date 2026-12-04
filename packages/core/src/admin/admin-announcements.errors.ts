import { AppError } from '../platform/errors/app-error';

const errors = {
  ANNOUNCEMENT_ENDED: { status: 400, message: 'Choose an end time in the future' },
  ANNOUNCEMENT_NOT_FOUND: { status: 404, message: 'Announcement not found' },
} as const;

export const announcementError = (code: keyof typeof errors) => new AppError(code, errors[code]);
