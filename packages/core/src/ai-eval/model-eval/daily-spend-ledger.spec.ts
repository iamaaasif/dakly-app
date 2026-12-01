import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, it } from 'vitest';

import { addSpent, limitForRun, parseUsdLimit, readSpentToday } from './daily-spend-ledger';

const newPath = () => join(mkdtempSync(join(tmpdir(), 'eval-ledger-')), 'ledger.json');

it('adds up runs on the same day and starts again on the next day', () => {
  const file = newPath();
  addSpent(file, new Date('2026-12-01T01:00:00Z'), 4_000_000);
  addSpent(file, new Date('2026-12-01T23:00:00Z'), 3_000_000);
  expect(readSpentToday(file, new Date('2026-12-01T23:30:00Z'))).toBe(7_000_000);
  expect(readSpentToday(file, new Date('2026-12-02T00:10:00Z'))).toBe(0);
});

it('limits a run to what is left of the day and refuses when nothing is left', () => {
  expect(limitForRun(4_000_000, 10_000_000, 8_000_000)).toBe(2_000_000);
  expect(limitForRun(4_000_000, 10_000_000, 0)).toBe(4_000_000);
  expect(() => limitForRun(4_000_000, 10_000_000, 10_000_000)).toThrow('used up');
});

it('refuses a limit that is not a positive number', () => {
  expect(parseUsdLimit('--max-usd', '4')).toBe(4);
  for (const bad of ['abc', '0', '-1', '', undefined])
    expect(() => parseUsdLimit('--max-usd-per-day', bad)).toThrow('--max-usd-per-day');
});
