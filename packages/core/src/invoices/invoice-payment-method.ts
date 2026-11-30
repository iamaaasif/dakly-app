import type { InvoicePaymentMethod } from '@dakly/contracts/billing';
import type { paymentGateways } from '@dakly/contracts/payments';

// City Bank is the Bangla QR acquirer; a manual payment has no method to show.
const methodByGateway: Record<(typeof paymentGateways)[number], InvoicePaymentMethod | null> = {
  bkash: 'bkash',
  nagad: 'nagad',
  city_bank: 'bangla_qr',
  manual: null,
};

export function invoicePaymentMethod(
  gateway: (typeof paymentGateways)[number],
): InvoicePaymentMethod | null {
  return methodByGateway[gateway];
}
