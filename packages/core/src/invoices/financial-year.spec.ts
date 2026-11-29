import { describe, expect, it } from 'vitest';

import { financialYearOf, invoiceNumber } from './financial-year';

describe('financialYearOf', () => {
  it('starts the new year on 1 July in Dhaka, not UTC', () => {
    expect(financialYearOf(new Date('2026-06-30T17:59:00Z'))).toBe('2025-26');
    expect(financialYearOf(new Date('2026-06-30T18:00:00Z'))).toBe('2026-27');
  });

  it('rolls the century over with two digits', () => {
    expect(financialYearOf(new Date('2099-08-01T00:00:00Z'))).toBe('2099-00');
  });
});

describe('invoiceNumber', () => {
  it('pads the sequence to six digits', () => {
    expect(invoiceNumber('2026-27', 123)).toBe('DK-2026-27-000123');
  });
});
