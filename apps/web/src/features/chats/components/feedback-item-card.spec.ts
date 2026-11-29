import { describe, expect, it } from 'vitest';

import { formatRatedAt } from './feedback-item-card';

const now = Date.parse('2026-11-29T10:00:00.000Z');

describe('formatRatedAt', () => {
  it('counts hours and minutes for today', () => {
    expect(formatRatedAt('2026-11-29T08:00:00.000Z', now)).toBe('2 h ago');
    expect(formatRatedAt('2026-11-29T09:30:00.000Z', now)).toBe('30 min ago');
  });

  it('says Yesterday for the day before and shows the date after that', () => {
    expect(formatRatedAt('2026-11-28T09:00:00.000Z', now)).toBe('Yesterday');
    expect(formatRatedAt('2026-11-10T09:00:00.000Z', now)).toBe('Nov 10');
  });
});
