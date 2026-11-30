import { describe, expect, it } from 'vitest';

import { invoicePaymentMethod } from './invoice-payment-method';

describe('invoicePaymentMethod', () => {
  it('names the wallet or QR the shop paid with and nothing for a manual payment', () => {
    expect(invoicePaymentMethod('bkash')).toBe('bkash');
    expect(invoicePaymentMethod('nagad')).toBe('nagad');
    expect(invoicePaymentMethod('city_bank')).toBe('bangla_qr');
    expect(invoicePaymentMethod('manual')).toBeNull();
  });
});
