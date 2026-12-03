import { Inject, Injectable } from '@nestjs/common';

import type { BotCheckDriver } from '@dakly/providers/bot-check/bot-check-driver';
import type { PaymentDriver } from '@dakly/providers/payment/payment-driver';

import { RateLimiter } from '../platform/cache/rate-limiter';
import { EnvelopeEncryption } from '../platform/crypto/envelope-encryption';
import { hashToken } from '../platform/crypto/token-hash';
import { hasDatabaseTransactionScope } from '../platform/database/scoped-transactions';
import { AppError } from '../platform/errors/app-error';
import {
  CustomerPaymentQuotesService,
  paymentLinkNotFound,
} from './customer-payment-quotes.service';
import { PAYMENT_DRIVERS } from './payment-drivers';
import { PAYMENT_ERRORS } from './payments.errors';
import { PaymentsRepository } from './payments.repository';
import { PaymentsService } from './payments.service';

export const CUSTOMER_PAYMENT_BOT_CHECK = Symbol('CUSTOMER_PAYMENT_BOT_CHECK');
export const CUSTOMER_PAYMENT_LINK_BASE = Symbol('CUSTOMER_PAYMENT_LINK_BASE');

type OpenPayment = Awaited<ReturnType<CustomerPaymentQuotesService['openPaymentForCode']>>;

@Injectable()
export class CustomerNagadCheckoutService {
  constructor(
    @Inject(CustomerPaymentQuotesService) private readonly quotes: CustomerPaymentQuotesService,
    @Inject(PaymentsRepository) private readonly payments: PaymentsRepository,
    @Inject(PaymentsService) private readonly transitions: PaymentsService,
    @Inject(EnvelopeEncryption) private readonly encryption: EnvelopeEncryption,
    @Inject(RateLimiter) private readonly limiter: RateLimiter,
    @Inject(CUSTOMER_PAYMENT_BOT_CHECK) private readonly bot: BotCheckDriver | null,
    @Inject(PAYMENT_DRIVERS) private readonly drivers: readonly PaymentDriver[],
    @Inject(CUSTOMER_PAYMENT_LINK_BASE) private readonly linkBase: string,
  ) {}

  get botCheckSiteKey() {
    return this.bot?.siteKey;
  }

  get isCheckoutAvailable() {
    return this.bot !== null;
  }

  async start(code: string, token: string, ip: string): Promise<{ redirectUrl: string }> {
    if (hasDatabaseTransactionScope())
      throw new AppError('PAYMENT_INSIDE_TRANSACTION', PAYMENT_ERRORS.PAYMENT_INSIDE_TRANSACTION);
    const ipKey = hashToken(ip).toString('hex');
    const attempt = await this.limiter.consume(`customer-payment:start:${ipKey}`, 20, 60);
    if (!attempt.allowed)
      throw new AppError('PAYMENT_LINK_RATE_LIMITED', PAYMENT_ERRORS.PAYMENT_LINK_RATE_LIMITED);
    if (!this.bot) throw gatewayUnavailable();
    if (!(await this.bot.verify(token, ip)))
      throw new AppError(
        'PAYMENT_LINK_BOT_CHECK_FAILED',
        PAYMENT_ERRORS.PAYMENT_LINK_BOT_CHECK_FAILED,
      );
    const payment = await this.quotes.openPaymentForCode(code);
    if (payment.intent.status === 'pending') return this.hostedCheckout(payment);

    // Prevent a second vendor initialization while the first may be running. Nagad's two
    // requests time out before the reservation expires.
    const reservation = await this.limiter.consume(
      `customer-payment:intent:${payment.intent.id}`,
      1,
      60,
    );
    if (!reservation.allowed)
      throw new AppError(
        'PAYMENT_LINK_START_IN_PROGRESS',
        PAYMENT_ERRORS.PAYMENT_LINK_START_IN_PROGRESS,
      );
    const reserved = await this.quotes.openPaymentForCode(code);
    if (reserved.intent.status === 'pending') return this.hostedCheckout(reserved);
    await this.openHostedCheckout(code, reserved);
    return this.hostedCheckout(await this.quotes.openPaymentForCode(code));
  }

  private hostedCheckout({ intent }: OpenPayment) {
    if (intent.status !== 'pending' || !intent.redirectUrl) throw paymentLinkNotFound();
    return { redirectUrl: hostedRedirect(intent.redirectUrl) };
  }

  private async openHostedCheckout(code: string, { storeId, intent }: OpenPayment) {
    const driver = this.drivers.find((candidate) => candidate.gateway === 'nagad');
    if (!driver) throw gatewayUnavailable();
    const credential =
      intent.credentialId &&
      (await this.payments.credential(storeId, intent.credentialId, 'nagad'));
    if (!credential || (credential.mode === 'sandbox') !== intent.isSandbox)
      throw paymentLinkNotFound();
    const keys = this.encryption.decrypt(
      { owner: 'store', storeId, purpose: 'payment-gateway-credentials' },
      credential,
    );
    try {
      const payment = await driver.createPayment(
        {
          amountPoisha: intent.amountPoisha,
          orderReference: intent.merchantReference,
          callbackUrl: `${this.linkBase}/pay/${code}?return=1`,
        },
        { flow: 'shop', mode: credential.mode, credentials: keys },
      );
      await this.transitions.redirected(
        storeId,
        intent.id,
        payment.gatewayPaymentId,
        hostedRedirect(payment.redirectUrl),
      );
    } finally {
      keys.fill(0);
    }
  }
}

function hostedRedirect(value: string) {
  const url = URL.parse(value);
  if (!url || url.protocol !== 'https:' || url.username || url.password) throw gatewayUnavailable();
  return value;
}

function gatewayUnavailable() {
  return new AppError('PAYMENT_GATEWAY_UNAVAILABLE', PAYMENT_ERRORS.PAYMENT_GATEWAY_UNAVAILABLE);
}
