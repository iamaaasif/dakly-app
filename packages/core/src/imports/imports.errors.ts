import { AppError, type ErrorCatalog } from '../platform/errors/app-error';

// Features 03 and 05: a customer or product file holds at most 50,000 rows.

const IMPORT_ERRORS = {
  IMPORT_FILE_CHANGED: {
    status: 409,
    message: 'The uploaded file changed after a batch was saved. Start a new import',
  },
  IMPORT_FILE_EMPTY: { status: 400, message: 'This file has no rows under its header' },
  IMPORT_FILE_TOO_MANY_ROWS: {
    status: 400,
    message: 'A file can hold at most 50,000 rows',
  },
  IMPORT_COLUMN_MISSING: { status: 400, message: 'A mapped column is not in this file' },
  IMPORT_FILE_NOT_UPLOADED: { status: 400, message: 'The file was not uploaded. Upload it again' },
  IMPORT_FILE_REJECTED: { status: 400, message: 'This file did not pass the upload check' },
  IMPORT_SCAN_UNAVAILABLE: { status: 503, message: 'The file check is unavailable. Try again' },
  IMPORT_FILE_TOO_LARGE: { status: 400, message: 'A file can be at most 10 MB' },
  IMPORT_NOT_FOUND: { status: 404, message: 'Import not found' },
  IMPORT_ALREADY_STARTED: { status: 409, message: 'This import has already started' },
  IMPORT_NOT_UNDOABLE: {
    status: 409,
    message: 'Only an import that has finished can be undone, and only once',
  },
  IMPORT_UNDO_EXPIRED: {
    status: 409,
    message: 'An import can be undone for 7 days after it finishes',
  },
  IMPORT_BEING_RUN: { status: 409, message: 'Another run is still importing this file' },
  IMPORT_RATE_LIMITED: {
    status: 429,
    message: 'A shop can upload at most 20 files of one kind an hour',
  },
} as const satisfies ErrorCatalog;

export function importError(code: keyof typeof IMPORT_ERRORS): AppError {
  return new AppError(code, IMPORT_ERRORS[code]);
}
