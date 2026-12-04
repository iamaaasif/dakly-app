import type { DigestTarget } from './notification-digest.service';

export function digestPeriod({ cadence, day }: Pick<DigestTarget, 'cadence' | 'day'>) {
  if (cadence === 'daily') return day;
  // The report covers yesterday. The weekly limit belongs to the current shop-local week.
  const localDay = new Date(`${day}T00:00:00Z`);
  localDay.setUTCDate(localDay.getUTCDate() + 1);
  localDay.setUTCDate(localDay.getUTCDate() - ((localDay.getUTCDay() + 6) % 7));
  return localDay.toISOString().slice(0, 10);
}
