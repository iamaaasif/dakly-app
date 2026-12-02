import { AppError, type ErrorCatalog } from '../../platform/errors/app-error';

const UNANSWERED_QUESTION_ERRORS = {
  UNANSWERED_QUESTION_NOT_FOUND: { status: 404, message: 'This question is already answered' },
} as const satisfies ErrorCatalog;

export function unansweredQuestionError(code: keyof typeof UNANSWERED_QUESTION_ERRORS): AppError {
  return new AppError(code, UNANSWERED_QUESTION_ERRORS[code]);
}
