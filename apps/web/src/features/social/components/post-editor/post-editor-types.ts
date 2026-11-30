import type { SchedulePostInput } from '@dakly/contracts/social';

export type PostWhen =
  { mode: 'draft' } | { mode: 'queue' } | { mode: 'time'; scheduledFor: string } | { mode: 'now' };

export function scheduleOf(when: PostWhen): SchedulePostInput | undefined {
  if (when.mode === 'queue') return { nextSlot: true };
  if (when.mode === 'time') return { scheduledFor: when.scheduledFor };
  // The API only accepts a future time, so "now" is the next minute.
  if (when.mode === 'now') return { scheduledFor: new Date(Date.now() + 60_000).toJSON() };
  return undefined;
}
