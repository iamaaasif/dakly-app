import { describe, expect, it } from 'vitest';

import { aiTopUpRefundBlock } from './ai-credit-refund';

const granted = new Date('2026-11-01T00:00:00Z');
const base = {
  purchase: { grantedAt: granted, refundedAt: null },
  config: { isEnabled: true, windowDays: 7 },
  isUsed: false,
  now: new Date('2026-11-05T00:00:00Z'),
};

describe('aiTopUpRefundBlock', () => {
  it('allows an unused top-up inside the window', () => {
    expect(aiTopUpRefundBlock(base)).toBeNull();
  });

  it('allows a refund on the last day of the window', () => {
    expect(aiTopUpRefundBlock({ ...base, now: new Date('2026-11-08T00:00:00Z') })).toBeNull();
  });

  it('blocks after the window', () => {
    expect(aiTopUpRefundBlock({ ...base, now: new Date('2026-11-08T00:00:01Z') })).toBe(
      'window_closed',
    );
  });

  it('blocks when credits were used', () => {
    expect(aiTopUpRefundBlock({ ...base, isUsed: true })).toBe('credits_used');
  });

  it('blocks when refunds are switched off', () => {
    expect(aiTopUpRefundBlock({ ...base, config: { isEnabled: false, windowDays: 7 } })).toBe(
      'refunds_off',
    );
  });

  it('blocks a top-up that was never granted or is already refunded', () => {
    expect(aiTopUpRefundBlock({ ...base, purchase: { grantedAt: null, refundedAt: null } })).toBe(
      'not_granted',
    );
    expect(
      aiTopUpRefundBlock({ ...base, purchase: { grantedAt: granted, refundedAt: granted } }),
    ).toBe('already_refunded');
  });
});
