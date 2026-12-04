import { describe, expect, it } from 'vitest';

import { scheduleAnnouncementSchema } from './admin-announcements';

const translation = { title: 'Maintenance', body: 'The shop dashboard may be unavailable.' };
const input = {
  kind: 'maintenance',
  display: 'banner',
  audience: { kind: 'all' },
  bangla: { title: 'রক্ষণাবেক্ষণ', body: 'ড্যাশবোর্ড সাময়িকভাবে বন্ধ থাকতে পারে।' },
  english: translation,
  startsAt: '2026-12-04T06:00:00Z',
  endsAt: '2026-12-04T07:00:00Z',
  reason: 'Notify shops before maintenance',
};

describe('scheduleAnnouncementSchema', () => {
  it('accepts a bilingual maintenance banner with an explicit window', () => {
    expect(scheduleAnnouncementSchema.parse(input)).toEqual(input);
  });

  it.each([
    { endsAt: input.startsAt },
    { endsAt: '2026-12-04T07:00:00' },
    { display: 'modal' },
    { audience: { kind: 'shops', storeIds: [] } },
    { english: { ...translation, body: '   ' } },
    { reason: 'Short' },
  ])('rejects an invalid schedule, audience, translation, or audit reason', (changes) => {
    expect(scheduleAnnouncementSchema.safeParse({ ...input, ...changes }).success).toBe(false);
  });
});
