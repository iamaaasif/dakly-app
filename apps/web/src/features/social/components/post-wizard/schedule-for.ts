import type { SchedulePostInput } from '@dakly/contracts/social';

import type { WizardWhen } from './use-post-wizard';

export function scheduleFor(when: WizardWhen): SchedulePostInput | undefined {
  if (when.mode === 'time') return { scheduledFor: when.scheduledFor };
  // The API only accepts a future time, so "now" is the next minute.
  if (when.mode === 'now') return { scheduledFor: new Date(Date.now() + 60_000).toJSON() };
  return undefined;
}
