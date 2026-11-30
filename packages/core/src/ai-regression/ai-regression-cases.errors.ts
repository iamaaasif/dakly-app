import { AppError, type ErrorCatalog } from '../platform/errors/app-error';

const AI_REGRESSION_ERRORS = {
  AI_REGRESSION_CASE_NOT_FOUND: { status: 404, message: 'Test case not found' },
} as const satisfies ErrorCatalog;

export const aiRegressionError = (code: keyof typeof AI_REGRESSION_ERRORS) =>
  new AppError(code, AI_REGRESSION_ERRORS[code]);
