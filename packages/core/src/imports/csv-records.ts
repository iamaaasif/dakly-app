import { MAX_IMPORT_ROWS } from '@dakly/contracts/contacts';

import { csvRecords } from '../platform/csv-records';
import { importError } from './imports.errors';

// Blank records are dropped as they are read and the count stops at the row limit, so a file of
// empty lines never builds a list of empty rows.
export function readCsvLines(file: string) {
  const records = csvRecords(file);
  const header = records.next().value?.cells ?? [];
  const lines: { rowNumber: number; cells: string[] }[] = [];
  for (const { rowNumber, cells, hasContent } of records) {
    if (!hasContent) continue;
    if (lines.length === MAX_IMPORT_ROWS) throw importError('IMPORT_FILE_TOO_MANY_ROWS');
    lines.push({ rowNumber, cells });
  }
  return { header, lines };
}
