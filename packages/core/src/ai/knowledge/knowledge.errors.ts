import { AppError, type ErrorCatalog } from '../../platform/errors/app-error';

const KNOWLEDGE_ERRORS = {
  KNOWLEDGE_ITEM_NOT_FOUND: { status: 404, message: 'Knowledge item not found' },
  KNOWLEDGE_FILE_NOT_FOUND: { status: 404, message: 'Knowledge file not found' },
  KNOWLEDGE_SCAN_UNAVAILABLE: { status: 503, message: 'The file could not be scanned yet' },
  KNOWLEDGE_LIMIT_REACHED: {
    status: 409,
    message: 'This shop has reached its limit of 500 knowledge items. Remove some and try again',
  },
  KNOWLEDGE_CSV_COLUMNS_MISSING: {
    status: 400,
    message: 'The first row must name the columns question and answer',
  },
  KNOWLEDGE_CSV_EMPTY: { status: 400, message: 'This file has no rows under its header' },
  KNOWLEDGE_CSV_TOO_MANY_ROWS: { status: 400, message: 'A file can hold at most 200 rows' },
  KNOWLEDGE_ASSIST_CREDITS_UNAVAILABLE: { status: 409, message: 'There are not enough AI credits' },
  KNOWLEDGE_ASSIST_UNAVAILABLE: { status: 503, message: 'AI could not help right now. Try again.' },
} as const satisfies ErrorCatalog;

export function knowledgeError(code: keyof typeof KNOWLEDGE_ERRORS): AppError {
  return new AppError(code, KNOWLEDGE_ERRORS[code]);
}
