import { AppError, type ErrorCatalog } from '../platform/errors/app-error';

const ANSWER_SUGGESTION_ERRORS = {
  ANSWER_SUGGESTION_NOT_FOUND: { status: 404, message: 'Suggested answer not found' },
  ANSWER_SUGGESTION_ALREADY_DECIDED: {
    status: 409,
    message: 'This suggested answer was already approved or dismissed',
  },
} as const satisfies ErrorCatalog;

export function answerSuggestionError(code: keyof typeof ANSWER_SUGGESTION_ERRORS): AppError {
  return new AppError(code, ANSWER_SUGGESTION_ERRORS[code]);
}
