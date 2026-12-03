import { BkashPaymentDriver } from '@dakly/providers/payment/bkash/bkash-payment-driver';
import { FakeNagadBillingDriver } from '@dakly/providers/payment/nagad/fake-nagad-billing-driver';
import { NagadPaymentDriver } from '@dakly/providers/payment/nagad/nagad-payment-driver';
import type { PaymentDriver } from '@dakly/providers/payment/payment-driver';

import type { Env } from '../platform/config/env';

export const PAYMENT_DRIVERS = Symbol('PAYMENT_DRIVERS');

// Dakly's own bKash account is optional: without it only shop credentials can pay through bKash.
export function buildPaymentDrivers(env: Env): PaymentDriver[] {
  const { BKASH_BILLING_APP_KEY: appKey, BKASH_BILLING_APP_SECRET: appSecret } = env;
  const { BKASH_BILLING_USERNAME: username, BKASH_BILLING_PASSWORD: password } = env;
  const billing =
    appKey && appSecret && username && password
      ? {
          mode: env.BKASH_BILLING_MODE ?? 'sandbox',
          credentials: { appKey, appSecret, username, password },
        }
      : undefined;
  return [new BkashPaymentDriver({ billing }), buildNagadDriver(env)];
}

function buildNagadDriver(env: Env): PaymentDriver {
  const mode = env.NAGAD_BILLING_MODE ?? 'sandbox';
  if (mode === 'fake') {
    if (env.NODE_ENV === 'production')
      throw new Error('NAGAD_BILLING_MODE=fake is not allowed in production');
    return new FakeNagadBillingDriver();
  }

  const { NAGAD_BILLING_MERCHANT_ID: merchantId } = env;
  const { NAGAD_BILLING_PRIVATE_KEY: merchantPrivateKey } = env;
  const { NAGAD_BILLING_PUBLIC_KEY: nagadPublicKey } = env;
  const nagadBilling =
    merchantId && merchantPrivateKey && nagadPublicKey
      ? {
          mode,
          credentials: { merchantId, merchantPrivateKey, nagadPublicKey },
        }
      : undefined;
  return new NagadPaymentDriver({ billing: nagadBilling });
}
