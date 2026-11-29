import { describe, expect, it } from 'vitest';

import type { InsightFigures } from '@dakly/contracts/customer-insights';

import { insightModelInput, isGroundedInFigures } from './customer-insight-sentences';

const places: InsightFigures = {
  kind: 'places',
  districts: [
    { district: 'ঢাকা', orders: 60, customers: 30, percentRepeat: 66.7 },
    { district: 'Chattogram', orders: 40, customers: 20, percentRepeat: 45 },
    { district: 'Sector 7', orders: 5, customers: 4, percentRepeat: 25 },
  ],
};
const regulars: InsightFigures = {
  kind: 'first_product_regulars',
  categories: [{ categoryName: 'Saree', customers: 6, boughtAgain: 4, percentBoughtAgain: 66.7 }],
};
const bestTime: InsightFigures = {
  kind: 'best_time',
  topSlots: [{ weekday: 5, hour: 20, orders: 50 }],
};

describe('insight sentences stay on the figures', () => {
  it.each([
    ['Bangla with Bangla digits', 'ঢাকায় ৬০টি অর্ডার, ৬৭ শতাংশ ক্রেতা আবার কিনেছেন।', places],
    ['Bangla with Latin digits', 'ঢাকায় 60টি অর্ডার এসেছে, চট্টগ্রামে নয়।', places],
    ['Banglish names kept as given', 'Saree প্রথমে কেনা ৬ জনের মধ্যে ৪ জন আবার কিনেছেন।', regulars],
    ['mixed text with a digit in a name', 'Sector 7 থেকে ৫টি অর্ডার, delivery charge দেখুন।', places],
    ['12-hour time for a 24-hour slot', 'শুক্রবার রাত ৮টায় ৫০টি অর্ডার এসেছে।', bestTime],
  ])('accepts %s', (_name, text, figures) => {
    expect(isGroundedInFigures(text, figures)).toBe(true);
  });

  it.each([
    ['an invented total', 'ঢাকায় ১০০টি অর্ডার এসেছে।', places],
    ['an invented discount', 'Saree-তে ১০ শতাংশ ছাড় দিন, ৪ জন আবার কিনেছেন।', regulars],
    ['a summed number', 'দুই শহরে মোট 100 অর্ডার (60 + 40)।', places],
    ['a wrong hour', 'শুক্রবার রাত ৯টায় ৫০টি অর্ডার।', bestTime],
  ])('rejects %s', (_name, text, figures) => {
    expect(isGroundedInFigures(text, figures)).toBe(false);
  });

  it('gives the model a 12-hour label for the best time', () => {
    expect(JSON.parse(insightModelInput(bestTime))).toMatchObject({
      topSlots: [{ hour: 20, time_label: '8 PM' }],
    });
    expect(JSON.parse(insightModelInput(places))).toEqual(places);
  });
});

describe('the reorder insight gives the model weeks, not dates', () => {
  const reorder: InsightFigures = {
    kind: 'due_to_reorder',
    dueNow: 12,
    weeks: [
      { weekStart: '2026-12-01', customers: 5 },
      { weekStart: '2026-12-08', customers: 7 },
    ],
  };

  it('replaces each date with its week number', () => {
    expect(JSON.parse(insightModelInput(reorder))).toEqual({
      kind: 'due_to_reorder',
      dueNow: 12,
      weeks: [
        { week: 1, customers: 5 },
        { week: 2, customers: 7 },
      ],
    });
  });

  it('accepts a week number and still rejects a written date', () => {
    expect(isGroundedInFigures('২য় সপ্তাহে ৭ জনের আবার কেনার কথা।', reorder)).toBe(true);
    expect(isGroundedInFigures('2026-12-15 তারিখে ৭ জন।', reorder)).toBe(false);
  });
});
