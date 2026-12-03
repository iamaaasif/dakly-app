import { z } from 'zod';

import { calendarDate } from './calendar-date';
import { MAX_IMPORT_COLUMNS } from './contacts';
import { toAsciiDigits } from './digits';
import { bdMobileSchema } from './phone';
import { takaInput } from './products';

const column = z
  .int()
  .min(0)
  .max(MAX_IMPORT_COLUMNS - 1);

export const posImportMappingSchema = z
  .strictObject({
    reference: column,
    soldAt: column,
    total: column,
    phone: column.optional(),
    name: column.optional(),
  })
  .refine(
    (mapping) => {
      const columns = Object.values(mapping).filter((value) => value !== undefined);
      return new Set(columns).size === columns.length;
    },
    {
      message: 'Use a different column for each sales field',
    },
  );

export const startPosImportSchema = z.strictObject({ mapping: posImportMappingSchema });
export const posImportIdSchema = z.uuid();

const soldAt = z
  .union(
    [calendarDate.transform((date) => `${date}T00:00:00+06:00`), z.iso.datetime({ offset: true })],
    {
      error: 'Use YYYY-MM-DD or a timestamp with a time zone',
    },
  )
  .transform((value) => new Date(value));

const optionalCell = <Schema extends z.ZodType>(schema: Schema) =>
  z.preprocess((value) => (value === '' ? undefined : value), schema.optional());
const cellText = z
  .string()
  .max(120)
  .regex(/^[^\p{Cc}]*$/u, 'Use text on one line');

export const posImportRowSchema = z.strictObject({
  reference: cellText.min(1, 'Enter a sale reference'),
  soldAt,
  total: z.string().max(20).transform(toAsciiDigits).pipe(takaInput),
  phone: optionalCell(bdMobileSchema),
  name: optionalCell(cellText),
});

export type PosImportMapping = z.infer<typeof posImportMappingSchema>;
export type PosImportSale = z.infer<typeof posImportRowSchema>;
export type StartPosImportInput = z.infer<typeof startPosImportSchema>;
export type PosPreviewResult = 'new' | 'linked' | 'already_imported' | 'conflict' | 'invalid';
export type PosImportPreview = {
  counts: Record<PosPreviewResult, number>;
  rows: { rowNumber: number; result: PosPreviewResult; message?: string }[];
};
