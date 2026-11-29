import { describe, expect, it } from 'vitest';

import { manualRefundFormSchema, refundFormSchema, takaTextToPoisha } from './refund-form-schema';

describe('refund form', () => {
  it('turns taka text into poisha without float errors', () => {
    expect(takaTextToPoisha('120')).toBe(12_000);
    expect(takaTextToPoisha('120.5')).toBe(12_050);
    expect(takaTextToPoisha('0.29')).toBe(29);
  });

  it('needs a plain taka amount, a reason of ten characters and the confirmation', () => {
    const valid = {
      amount: '50.00',
      reason: 'Charged twice for one plan',
      confirmed: true,
      gatewayReference: '',
    };
    expect(refundFormSchema.safeParse(valid).success).toBe(true);
    expect(refundFormSchema.safeParse({ ...valid, amount: '-5' }).success).toBe(false);
    expect(refundFormSchema.safeParse({ ...valid, amount: '1.234' }).success).toBe(false);
    expect(refundFormSchema.safeParse({ ...valid, reason: 'short' }).success).toBe(false);
    expect(refundFormSchema.safeParse({ ...valid, confirmed: false }).success).toBe(false);
  });

  it('needs the panel reference for a refund made outside Dakly', () => {
    const valid = {
      amount: '50',
      reason: 'Charged twice for one plan',
      confirmed: true,
      gatewayReference: '',
    };
    expect(refundFormSchema.safeParse(valid).success).toBe(true);
    expect(manualRefundFormSchema.safeParse(valid).success).toBe(false);
    expect(
      manualRefundFormSchema.safeParse({ ...valid, gatewayReference: 'NAGAD-77' }).success,
    ).toBe(true);
  });
});
