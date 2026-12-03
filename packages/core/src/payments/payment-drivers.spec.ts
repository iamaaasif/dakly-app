import { describe, expect, it } from 'vitest';

import type { Env } from '../platform/config/env';
import { buildPaymentDrivers } from './payment-drivers';

const callbackUrl = 'http://localhost:3000/billing/ai-credits/fixture';
const input = { amountPoisha: 12000, orderReference: 'DK-TEST-1', callbackUrl };
const billing = { flow: 'billing' } as const;
const fake = { NODE_ENV: 'test', NAGAD_BILLING_MODE: 'fake' } as Env;

function nagad(env: Env) {
  return buildPaymentDrivers(env).find((driver) => driver.gateway === 'nagad')!;
}

describe('Nagad billing driver selection', () => {
  it('runs a credential-free local checkout that the verifier can read in another process', async () => {
    const started = await nagad(fake).createPayment(input, billing);
    const callback = new URL(started.redirectUrl);
    expect(callback.origin + callback.pathname).toBe(callbackUrl);
    expect(callback.searchParams.get('paymentRefId')).toBe(started.gatewayPaymentId);
    expect(await nagad(fake).getStatus(started.gatewayPaymentId, billing)).toMatchObject({
      status: 'paid',
      amountPoisha: input.amountPoisha,
      currency: 'BDT',
      merchantReference: input.orderReference,
    });
  });

  it('keeps a fake payment from passing a verification lookup with a foreign reference', async () => {
    expect(await nagad(fake).getStatus('unrecognised-reference', billing)).toEqual({
      status: 'failed',
    });
  });

  it('refuses fake operational billing in production', () => {
    expect(() => nagad({ ...fake, NODE_ENV: 'production' })).toThrow(
      'NAGAD_BILLING_MODE=fake is not allowed in production',
    );
  });

  it('requires sandbox credentials and does not fall back to fake settlement', async () => {
    const sandbox = { ...fake, NAGAD_BILLING_MODE: 'sandbox' } as const;
    await expect(nagad(sandbox).createPayment(input, billing)).rejects.toThrow(
      'Nagad billing account is not configured',
    );
  });
});
