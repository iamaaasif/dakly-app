import { describe, expect, it } from 'vitest';

import { readPosImportRows } from './pos-import-rows';

const mapping = { reference: 2, soldAt: 0, total: 3, phone: 1, name: 4 };
const today = new Date('2026-12-03T06:00:00Z');

describe('POS CSV rows', () => {
  it('maps columns, keeps exact poisha and normalizes Bangla phone digits and local dates', () => {
    const result = readPosImportRows(
      'Date,Mobile,Receipt,Taka,Name\n2026-12-02,০১৭১২৩৪৫৬৭৮,POS-1,1500.45,"রিনা, ঢাকা"\n2026-12-03T08:20:00+06:00,,POS-2,2.05,',
      mapping,
      today,
    );
    expect(result.rows).toEqual([
      {
        rowNumber: 2,
        sale: {
          reference: 'POS-1',
          soldAt: new Date('2026-12-01T18:00:00Z'),
          total: 150045,
          phone: '01712345678',
          name: 'রিনা, ঢাকা',
        },
      },
      {
        rowNumber: 3,
        sale: { reference: 'POS-2', soldAt: new Date('2026-12-03T02:20:00Z'), total: 205 },
      },
    ]);
    expect(result.errors).toEqual([]);
  });

  it('reports malformed phone, future sale, over-precise money and duplicate receipt rows', () => {
    const result = readPosImportRows(
      [
        'Date,Mobile,Receipt,Taka,Name',
        '2026-12-01,1234,POS-1,100,',
        '2026-12-05,,POS-2,100,',
        '2026-12-01,,POS-3,3.145,',
        '2026-12-01,,POS-4,100,',
        '2026-12-01,,POS-4,100,',
      ].join('\n'),
      mapping,
      today,
    );
    expect(result.rows.map(({ rowNumber }) => rowNumber)).toEqual([5]);
    expect(result.errors.map(({ rowNumber, field }) => [rowNumber, field])).toEqual([
      [2, 'phone'],
      [3, 'soldAt'],
      [4, 'total'],
      [6, 'reference'],
    ]);
    expect(result.errors.map(({ message }) => message).join(' ')).not.toContain('1234');
  });
});
