import { describe, expect, it } from 'vitest';

import { festivalCalendar, upcomingFestivals } from './festival-calendar';

describe('upcomingFestivals', () => {
  it('counts days from the given Dhaka day, soonest first, within the window', () => {
    const found = upcomingFestivals('2026-11-29', 45, 5);
    expect(found.map(({ name, daysAway }) => [name, daysAway])).toEqual([
      ['Victory Day', 17],
      ['Christmas', 26],
    ]);
  });

  it('includes a festival that is today and leaves out one already past', () => {
    const found = upcomingFestivals('2026-12-16', 3, 5);
    expect(found.map(({ name, daysAway }) => [name, daysAway])).toEqual([['Victory Day', 0]]);
  });

  it('reaches into the next year and stops at the limit', () => {
    const found = upcomingFestivals('2026-12-20', 90, 2);
    expect(found.map(({ name }) => name)).toEqual([
      'Christmas',
      'International Mother Language Day',
    ]);
  });

  it('returns nothing when no festival is near', () => {
    expect(upcomingFestivals('2027-06-01', 30, 5)).toEqual([]);
  });

  it('keeps every date inside the year of its list', () => {
    for (const { year, festivals } of festivalCalendar)
      for (const { date } of festivals) expect(date.startsWith(`${year}-`)).toBe(true);
  });
});
