import { describe, expect, it, vi } from 'vitest';

import type { BotCheckDriver } from '@dakly/providers/bot-check/bot-check-driver';
import type { PaymentDriver } from '@dakly/providers/payment/payment-driver';

import type { RateLimiter } from '../platform/cache/rate-limiter';
import type { EnvelopeEncryption } from '../platform/crypto/envelope-encryption';
import { CustomerNagadCheckoutService } from './customer-nagad-checkout.service';
import type { CustomerPaymentQuotesService } from './customer-payment-quotes.service';
import type { PaymentsRepository } from './payments.repository';
import type { PaymentsService } from './payments.service';

const hosted = 'https://nagad.example.test/checkout';
const created = {
  id: 'intent',
  status: 'created',
  credentialId: 'credentials',
  merchantReference: 'merchant-ref',
  amountPoisha: 3250,
  isSandbox: true,
};
const pending = { ...created, status: 'pending', redirectUrl: hosted };

function checkout() {
  const bot = {
    siteKey: 'public-site-key',
    verify: vi.fn(async () => true),
  } satisfies BotCheckDriver;
  const resolve = vi.fn(async () => ({ storeId: 'shop', intent: created }));
  const quote = { openPaymentForCode: resolve };
  const credential = vi.fn(async () => ({ mode: 'sandbox' }));
  const limiter = {
    consume: vi.fn<RateLimiter['consume']>(async () => ({ allowed: true, retryAfter: 0 })),
  };
  const redirect = vi.fn(async () => {});
  const createPayment = vi.fn<PaymentDriver['createPayment']>(async () => ({
    gatewayPaymentId: 'gateway-id',
    redirectUrl: hosted,
  }));
  const keys = Buffer.from('temporary test credentials');
  const service = new CustomerNagadCheckoutService(
    quote as unknown as CustomerPaymentQuotesService,
    { credential } as unknown as PaymentsRepository,
    { redirected: redirect } as unknown as PaymentsService,
    { decrypt: () => keys } as unknown as EnvelopeEncryption,
    limiter as unknown as RateLimiter,
    bot,
    [{ gateway: 'nagad', createPayment } as PaymentDriver],
    'https://links.example.test/l',
  );
  return { service, bot, resolve, credential, limiter, redirect, createPayment, keys };
}

describe('customer Nagad checkout', () => {
  it('opens the shop merchant checkout for the stored poisha and clears the decrypted keys', async () => {
    const { service, resolve, createPayment, credential, redirect, keys } = checkout();
    resolve.mockResolvedValueOnce({ storeId: 'shop', intent: created });
    resolve.mockResolvedValueOnce({ storeId: 'shop', intent: created });
    resolve.mockResolvedValueOnce({ storeId: 'shop', intent: pending });
    await expect(service.start('short-code', 'token', '192.0.2.1')).resolves.toEqual({
      redirectUrl: hosted,
    });
    expect(credential).toHaveBeenCalledWith('shop', 'credentials', 'nagad');
    expect(createPayment).toHaveBeenCalledWith(
      {
        amountPoisha: 3250,
        orderReference: 'merchant-ref',
        callbackUrl: 'https://links.example.test/l/pay/short-code?return=1',
      },
      { flow: 'shop', mode: 'sandbox', credentials: keys },
    );
    expect(redirect).toHaveBeenCalledWith('shop', 'intent', 'gateway-id', hosted);
    expect(keys.every((byte) => byte === 0)).toBe(true);
  });

  it('resumes a pending checkout after Turnstile without creating another vendor payment', async () => {
    const { service, resolve, bot, createPayment } = checkout();
    resolve.mockResolvedValueOnce({ storeId: 'shop', intent: pending });
    await expect(service.start('short-code', 'token', '192.0.2.1')).resolves.toEqual({
      redirectUrl: hosted,
    });
    expect(bot.verify).toHaveBeenCalledWith('token', '192.0.2.1');
    expect(createPayment).not.toHaveBeenCalled();
  });

  it('resumes a checkout opened before this request acquired its reservation', async () => {
    const { service, resolve, createPayment } = checkout();
    resolve.mockResolvedValueOnce({ storeId: 'shop', intent: created });
    resolve.mockResolvedValueOnce({ storeId: 'shop', intent: pending });
    await expect(service.start('short-code', 'token', '192.0.2.1')).resolves.toEqual({
      redirectUrl: hosted,
    });
    expect(createPayment).not.toHaveBeenCalled();
  });

  it('rejects an unsafe hosted response before persisting it and clears the keys', async () => {
    const { service, createPayment, redirect, keys } = checkout();
    createPayment.mockResolvedValue({
      gatewayPaymentId: 'bad',
      redirectUrl: 'javascript:alert(1)',
    });
    await expect(service.start('short-code', 'token', '192.0.2.1')).rejects.toMatchObject({
      code: 'PAYMENT_GATEWAY_UNAVAILABLE',
    });
    expect(redirect).not.toHaveBeenCalled();
    expect(keys.every((byte) => byte === 0)).toBe(true);
  });

  it('rejects an invalid Turnstile token before sending any payment', async () => {
    const { service, bot, createPayment } = checkout();
    bot.verify.mockResolvedValue(false);
    await expect(service.start('short-code', 'invalid', '192.0.2.1')).rejects.toMatchObject({
      code: 'PAYMENT_LINK_BOT_CHECK_FAILED',
    });
    expect(createPayment).not.toHaveBeenCalled();
  });

  it('rejects a second start for the same link while a start is reserved', async () => {
    const { service, limiter, createPayment } = checkout();
    limiter.consume
      .mockResolvedValueOnce({ allowed: true, retryAfter: 0 })
      .mockResolvedValueOnce({ allowed: false, retryAfter: 40 });
    await expect(service.start('short-code', 'token', '192.0.2.1')).rejects.toMatchObject({
      code: 'PAYMENT_LINK_START_IN_PROGRESS',
    });
    expect(createPayment).not.toHaveBeenCalled();
  });
});
