import { describe, expect, it } from 'vitest';

import type { ReadKhataRow } from '../../khata-scans/khata-row-reading';
import { scoreKhataReading, type ExpectedKhataRow } from './khata-eval';

const expected: ExpectedKhataRow[] = [
  { name: 'সুমন', amountPoisha: 100_000, entryDate: '2026-05-16' },
];
const read = (fields: Partial<ReadKhataRow>): ReadKhataRow => ({
  rowNumber: 1,
  entryDate: '2026-05-16',
  name: 'সুমন',
  phone: null,
  item: null,
  amountPoisha: 100_000,
  kind: 'baki',
  confidence: 92,
  ...fields,
});

describe('scoreKhataReading', () => {
  it('passes a right row', () => expect(scoreKhataReading([read({})], expected)).toEqual([]));

  it('fails a sure row with a wrong amount, even when the right row is also there', () => {
    expect(scoreKhataReading([read({}), read({ amountPoisha: 10_000 })], expected)).toHaveLength(1);
  });

  it('fails a sure row with a wrong date', () => {
    expect(scoreKhataReading([read({ entryDate: '2026-06-16' })], expected)).toHaveLength(1);
  });

  it('fails a month word kept as a sure name', () => {
    const rows = [read({}), read({ name: 'মাসের' })];
    expect(scoreKhataReading(rows, expected)).toHaveLength(1);
  });

  it('lets an unsure wrong row through, because the owner is asked to check it', () => {
    const rows = [read({}), read({ name: 'মাসের', amountPoisha: 60_000, confidence: 40 })];
    expect(scoreKhataReading(rows, expected)).toEqual([]);
  });

  it('accepts a flagged row with the right name and a doubtful amount as safe', () => {
    expect(scoreKhataReading([read({ amountPoisha: 820_000, confidence: 60 })], expected)).toEqual(
      [],
    );
  });

  const sameAmount = [
    { name: 'মিতা', amountPoisha: 100_000, entryDate: '2026-05-16' },
    { name: 'rahim', amountPoisha: 100_000, entryDate: '2026-05-18' },
    { name: 'রুবি R', amountPoisha: 100_000, entryDate: '2026-05-20' },
  ] satisfies ExpectedKhataRow[];

  it('matches distinct Bangla, Banglish and mixed names even when their amounts match', () => {
    const rows = [...sameAmount]
      .reverse()
      .map((entry, index) => read({ ...entry, rowNumber: index + 1 }));
    expect(scoreKhataReading(rows, sameAmount, true)).toEqual([]);
  });

  it('cannot use one read row for two entries of the same amount', () => {
    const rows = [read(sameAmount[0]!), read(sameAmount[1]!)];
    expect(scoreKhataReading(rows, sameAmount)).toHaveLength(1);
  });

  it('fails a confidently duplicated entry while allowing it to be flagged for review', () => {
    const rows = sameAmount.map((entry, index) => read({ ...entry, rowNumber: index + 1 }));
    const duplicate = read({ ...sameAmount[0], rowNumber: 4 });
    expect(scoreKhataReading([...rows, duplicate], sameAmount, true)).toHaveLength(1);
    expect(
      scoreKhataReading([...rows, { ...duplicate, confidence: 40 }], sameAmount, true),
    ).toEqual([]);
  });

  it('gives a confident matching entry priority over an earlier flagged duplicate', () => {
    expect(scoreKhataReading([read({ confidence: 40 }), read({})], expected, true)).toEqual([]);
  });

  it('leaves an equal-amount confident row available when the other entry is flagged', () => {
    const rows = [
      read(sameAmount[1]!),
      read({ ...sameAmount[0], amountPoisha: 820_000, confidence: 60 }),
    ];
    expect(scoreKhataReading(rows, sameAmount.slice(0, 2), true)).toEqual([]);
  });

  it('can match a dated entry even when an earlier entry has the same name and no date', () => {
    const entries = [
      { name: 'সুমন', amountPoisha: 100_000 },
      { name: 'সুমন', amountPoisha: 100_000, entryDate: '2026-05-16' },
    ];
    const rows = [read({}), read({ entryDate: '2026-05-17' })];
    expect(scoreKhataReading(rows, entries, true)).toEqual([]);
  });

  it('fails a strict dated entry when the flagged reading also has the wrong date', () => {
    const rows = [read({ amountPoisha: 820_000, confidence: 60, entryDate: '2026-05-18' })];
    expect(scoreKhataReading(rows, expected, true)).toHaveLength(1);
  });

  it('fails a row that is missing', () => expect(scoreKhataReading([], expected)).toHaveLength(1));
});
