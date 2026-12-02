import { existsSync, readFileSync, writeFileSync } from 'node:fs';

type Ledger = { day: string; microUsd: number };

// The UTC day is used so the limit does not move with the machine's time zone.
export function utcDay(now: Date) {
  return now.toISOString().slice(0, 10);
}

export function readSpentToday(path: string, now: Date) {
  if (!existsSync(path)) return 0;
  try {
    const ledger = JSON.parse(readFileSync(path, 'utf8')) as Ledger;
    return ledger.day === utcDay(now) ? ledger.microUsd : 0;
  } catch {
    // A damaged file must not block a run; the next write replaces it.
    return 0;
  }
}

export function addSpent(path: string, now: Date, microUsd: number) {
  const ledger: Ledger = { day: utcDay(now), microUsd: readSpentToday(path, now) + microUsd };
  writeFileSync(path, JSON.stringify(ledger));
}

// What one run may still spend: the smaller of its own limit and what is left of the day.
export function limitForRun(
  runLimitMicroUsd: number,
  dayLimitMicroUsd: number,
  spentMicroUsd: number,
) {
  const left = dayLimitMicroUsd - spentMicroUsd;
  if (left <= 0)
    throw new Error(
      `Daily eval spend limit of $${dayLimitMicroUsd / 1e6} is used up. Pass --max-usd-per-day to raise it.`,
    );
  return Math.min(runLimitMicroUsd, left);
}

// A value such as "abc" would become NaN, and Math.min with NaN would remove the limit.
export function parseUsdLimit(flag: string, value: string | undefined) {
  const dollars = Number(value);
  if (!Number.isFinite(dollars) || dollars <= 0)
    throw new Error(`${flag} must be a number above 0, got "${value}"`);
  return dollars;
}
