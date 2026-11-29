import { describe, expect, it } from 'vitest';

import { upcomingFestivals } from './festival-calendar';

describe('upcomingFestivals', () => {
  it('lists festivals from today, soonest first, within the window', () => {
    const found = upcomingFestivals('2026-12-10', 20, 5);
    expect(found.map(({ name, daysAway }) => [name, daysAway])).toEqual([
      ['Victory Day', 6],
      ['Winter season sale', 10],
      ['Christmas', 15],
    ]);
  });

  it('includes a festival that is today and leaves out one already past', () => {
    const found = upcomingFestivals('2026-12-16', 3, 5);
    expect(found.map(({ name, daysAway }) => [name, daysAway])).toEqual([['Victory Day', 0]]);
  });

  it('stops at the limit', () => {
    expect(upcomingFestivals('2026-12-10', 400, 2)).toHaveLength(2);
  });

  it('returns nothing when no festival is near', () => {
    expect(upcomingFestivals('2027-06-01', 30, 5)).toEqual([]);
  });
});
