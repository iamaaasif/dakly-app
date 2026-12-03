import { AppError } from '../platform/errors/app-error';

const errors = {
  ABUSE_REPORT_NOT_FOUND: { status: 404, message: 'Abuse report not found' },
  ABUSE_REPORT_ALREADY_RESOLVED: { status: 409, message: 'This report has already been resolved' },
  ABUSE_WARNING_NO_RECIPIENT: { status: 409, message: 'This shop has no owner to warn' },
} as const;

export const abuseReportError = (code: keyof typeof errors) => new AppError(code, errors[code]);
