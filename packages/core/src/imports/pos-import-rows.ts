import {
  posImportRowSchema,
  type PosImportMapping,
  type PosImportSale,
} from '@dakly/contracts/pos-imports';

import { readCsvLines } from './csv-records';
import type { ImportFile } from './import-runner';
import { importError } from './imports.errors';

export type PosImportRow = { rowNumber: number; sale: PosImportSale };

export function readPosImportRows(
  file: string,
  mapping: PosImportMapping,
  now: Date,
): ImportFile<PosImportRow> {
  const { header, lines } = readCsvLines(file);
  if (!lines.length) throw importError('IMPORT_FILE_EMPTY');
  const columns = Object.entries(mapping).flatMap(([field, index]) =>
    index === undefined ? [] : [{ field, index }],
  );
  if (columns.some(({ index }) => index >= header.length))
    throw importError('IMPORT_COLUMN_MISSING');

  const rows: PosImportRow[] = [];
  const errors: ImportFile<PosImportRow>['errors'] = [];
  const seen = new Set<string>();
  for (const { rowNumber, cells } of lines) {
    const data = Object.fromEntries(
      columns.map(({ field, index }) => [field, cells[index]?.trim() ?? '']),
    );
    const parsed = posImportRowSchema.safeParse(data);
    if (!parsed.success) {
      errors.push(
        ...parsed.error.issues.map(({ path, message }) => ({
          rowNumber,
          field: String(path[0]),
          message,
        })),
      );
    } else if (parsed.data.soldAt > now) {
      errors.push({ rowNumber, field: 'soldAt', message: 'The sale cannot be in the future' });
    } else if (seen.has(parsed.data.reference)) {
      errors.push({
        rowNumber,
        field: 'reference',
        message: 'An earlier row has this sale reference',
      });
    } else {
      seen.add(parsed.data.reference);
      rows.push({ rowNumber, sale: parsed.data });
    }
  }
  return { rows, errors, rowsTotal: lines.length, rowsFailed: lines.length - rows.length };
}
