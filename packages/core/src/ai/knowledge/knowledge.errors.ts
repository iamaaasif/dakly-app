import { AppError, type ErrorCatalog } from '../../platform/errors/app-error';

const KNOWLEDGE_ERRORS = {
  KNOWLEDGE_ITEM_NOT_FOUND: { status: 404, message: 'Knowledge item not found' },
  KNOWLEDGE_FILE_NOT_FOUND: { status: 404, message: 'Knowledge file not found' },
  KNOWLEDGE_ASSIST_CREDITS_UNAVAILABLE: { status: 409, message: 'There are not enough AI credits' },
  KNOWLEDGE_ASSIST_UNAVAILABLE: { status: 503, message: 'AI could not help right now. Try again.' },
} as const satisfies ErrorCatalog;

export function knowledgeError(code: keyof typeof KNOWLEDGE_ERRORS): AppError {
  return new AppError(code, KNOWLEDGE_ERRORS[code]);
}
