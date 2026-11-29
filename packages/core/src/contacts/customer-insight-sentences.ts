import type { InsightFigures } from '@dakly/contracts/customer-insights';

const BANGLA_ZERO = '০'.codePointAt(0) ?? 0;

export type InsightSentences = { fact: string; tip: string };

// The model sees the figures plus a 12-hour label, so it can say "রাত ৮টা" without doing sums.
export function insightModelInput(figures: InsightFigures): string {
  // Dates are given as week 1 to 4: a written date is a pile of numbers the guard cannot vouch for.
  if (figures.kind === 'due_to_reorder')
    return JSON.stringify({
      kind: figures.kind,
      dueNow: figures.dueNow,
      weeks: figures.weeks.map((week, index) => ({ week: index + 1, customers: week.customers })),
    });
  if (figures.kind !== 'best_time') return JSON.stringify(figures);
  return JSON.stringify({
    ...figures,
    topSlots: figures.topSlots.map((slot) => ({
      ...slot,
      time_label: `${slot.hour % 12 === 0 ? 12 : slot.hour % 12} ${slot.hour < 12 ? 'AM' : 'PM'}`,
    })),
  });
}

function numbersIn(value: unknown, found: Set<number>) {
  if (typeof value === 'number') {
    found.add(value);
    found.add(Math.round(value));
  } else if (Array.isArray(value)) {
    for (const item of value) numbersIn(item, found);
  } else if (value && typeof value === 'object') {
    for (const item of Object.values(value)) numbersIn(item, found);
  }
}

function toLatinDigits(text: string): string {
  return text.replace(/[০-৯]/g, (digit) =>
    String((digit.codePointAt(0) ?? BANGLA_ZERO) - BANGLA_ZERO),
  );
}

// The model may not add a number of its own: every number in a sentence must be one the
// fixed calculation produced (or its whole-number rounding or 12-hour clock form).
export function isGroundedInFigures(text: string, figures: InsightFigures): boolean {
  const allowed = new Set<number>();
  numbersIn(figures, allowed);
  if (figures.kind === 'best_time')
    for (const slot of figures.topSlots) allowed.add(slot.hour % 12 === 0 ? 12 : slot.hour % 12);
  if (figures.kind === 'due_to_reorder')
    figures.weeks.forEach((_, index) => allowed.add(index + 1));
  const names = nameDigits(figures);
  const spoken = toLatinDigits(text);
  const withoutNames = names.reduce((rest, name) => rest.split(name).join(' '), spoken);
  return (withoutNames.match(/\d+(?:\.\d+)?/g) ?? []).every((digits) =>
    allowed.has(Number(digits)),
  );
}

// A district or category name that contains a digit ("Sector 7") is not a figure.
function nameDigits(figures: InsightFigures): string[] {
  if (figures.kind === 'places') return figures.districts.map((row) => toLatinDigits(row.district));
  if (figures.kind === 'first_product_regulars')
    return figures.categories.map((row) => toLatinDigits(row.categoryName));
  return [];
}
