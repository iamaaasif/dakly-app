import { describe, expect, it } from 'vitest';

import { replyWindow } from './reply-window';

const now = Date.parse('2026-11-22T10:00:00Z');
const hoursFromNow = (hours: number) => new Date(now + hours * 3_600_000).toISOString();

describe('reply window', () => {
  it('counts the hours left in the 24-hour window', () => {
    expect(replyWindow({ channel: 'messenger', windowExpiresAt: hoursFromNow(22.5) }, now)).toEqual(
      {
        state: 'open',
        label: 'Reply within 23 h',
      },
    );
  });

  it('counts the days left in the seven-day human-agent window', () => {
    expect(
      replyWindow({ channel: 'messenger', windowExpiresAt: hoursFromNow(-30) }, now).label,
    ).toBe('Human-agent reply window: 5d left');
  });

  it('allows a reply for seven days after the customer last wrote', () => {
    expect(
      replyWindow({ channel: 'instagram', windowExpiresAt: hoursFromNow(-30) }, now).state,
    ).toBe('human-agent');
    expect(
      replyWindow({ channel: 'instagram', windowExpiresAt: hoursFromNow(-24 * 6 - 1) }, now).state,
    ).toBe('closed');
  });

  it('closes a Messenger chat that never had a customer message', () => {
    expect(replyWindow({ channel: 'messenger', windowExpiresAt: null }, now).state).toBe('closed');
  });

  it('lets WhatsApp reply inside 24 hours and asks for a template after, with no human-agent days', () => {
    expect(replyWindow({ channel: 'whatsapp', windowExpiresAt: hoursFromNow(5) }, now)).toEqual({
      state: 'open',
      label: 'Reply within 5 h',
    });
    for (const windowExpiresAt of [hoursFromNow(-1), hoursFromNow(-30), null])
      expect(replyWindow({ channel: 'whatsapp', windowExpiresAt }, now).state).toBe(
        'template-only',
      );
  });
});
