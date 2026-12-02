import { describe, expect, it, vi } from 'vitest';

import type { PaymentDriver } from '@dakly/providers/payment/payment-driver';

import { BillingPaymentStartService } from './billing-payment-start.service';
import type { PaymentsRepository } from './payments.repository';
import { PaymentsService } from './payments.service';

function setup(gateway: PaymentDriver['gateway']) {
  const intent = {
    flow: 'billing',
    gateway,
    amountPoisha: 40000,
    merchantReference: 'DK-order',
  };
  const createPayment = vi.fn(async () => ({
    gatewayPaymentId: 'gateway-payment',
    redirectUrl: 'https://checkout.example/payment',
  }));
  const redirected = vi.fn();
  const payments = {
    redirected,
    requireAvailableGateway: PaymentsService.prototype.requireAvailableGateway,
  } as unknown as PaymentsService;
  const repository = { find: async () => intent } as unknown as PaymentsRepository;
  const driver = { gateway, createPayment } as PaymentDriver;
  const start = new BillingPaymentStartService(payments, repository, [driver]);
  return { start, createPayment, redirected };
}

describe('BillingPaymentStartService', () => {
  it.each(['bkash', 'city_bank'] as const)('refuses to start a %s intent', async (gateway) => {
    const { start, createPayment } = setup(gateway);
    await expect(
      start.start('shop', 'intent', 'https://dakly.example/callback'),
    ).rejects.toMatchObject({
      code: 'PAYMENT_GATEWAY_COMING_SOON',
    });
    expect(createPayment).not.toHaveBeenCalled();
  });

  it('opens a Nagad checkout for the stored intent', async () => {
    const { start, redirected } = setup('nagad');
    await expect(start.start('shop', 'intent', 'https://dakly.example/callback')).resolves.toBe(
      'https://checkout.example/payment',
    );
    expect(redirected).toHaveBeenCalledWith('shop', 'intent', 'gateway-payment');
  });
});
