import { Inject, Injectable } from '@nestjs/common';

import type { CustomerPaymentQuote } from '@dakly/contracts/payments';

import { RateLimiter } from '../platform/cache/rate-limiter';
import { Clock } from '../platform/clock';
import { hashToken } from '../platform/crypto/token-hash';
import { AppError } from '../platform/errors/app-error';
import { PaymentCallbacksRepository } from './payment-callbacks.repository';
import { PAYMENT_ERRORS } from './payments.errors';
import { PaymentsRepository } from './payments.repository';

const VIEWS_PER_IP_PER_MINUTE = 120;

@Injectable()
export class CustomerPaymentQuotesService {
  constructor(
    @Inject(PaymentCallbacksRepository) private readonly references: PaymentCallbacksRepository,
    @Inject(PaymentsRepository) private readonly payments: PaymentsRepository,
    @Inject(RateLimiter) private readonly limiter: RateLimiter,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  async quote(code: string, ip: string): Promise<CustomerPaymentQuote> {
    const ipKey = hashToken(ip).toString('hex');
    const limit = await this.limiter.consume(
      `customer-payment:quote:${ipKey}`,
      VIEWS_PER_IP_PER_MINUTE,
      60,
    );
    if (!limit.allowed)
      throw new AppError('PAYMENT_LINK_RATE_LIMITED', PAYMENT_ERRORS.PAYMENT_LINK_RATE_LIMITED);

    const { storeId, intent } = await this.orderPaymentForCode(code);
    if (
      intent.voidedAt ||
      intent.expiresAt <= this.clock.now() ||
      (intent.status !== 'created' && intent.status !== 'pending')
    )
      throw paymentLinkNotFound();

    if (intent.status === 'created') {
      const accounts = await this.payments.nagadCredentials(storeId);
      if (!accounts.some(({ id, status }) => id === intent.credentialId && status === 'connected'))
        throw paymentLinkNotFound();
    }
    return {
      amountPoisha: intent.amountPoisha,
      expiresAt: intent.expiresAt.toISOString(),
      status: intent.status,
    };
  }

  private async orderPaymentForCode(code: string) {
    const location = await this.references.findByReference(code);
    if (!location) throw paymentLinkNotFound();
    const { store_id: storeId, payment_intent_id: intentId } = location;
    const intent = await this.payments.find(storeId, intentId);
    // This resolver also serves webhooks. A merchant reference alone grants no customer access.
    if (
      intent?.shortCode !== code ||
      intent.flow !== 'shop' ||
      intent.gateway !== 'nagad' ||
      !intent.orderId
    )
      throw paymentLinkNotFound();

    return { storeId, intent };
  }
}

function paymentLinkNotFound() {
  return new AppError('PAYMENT_LINK_NOT_FOUND', PAYMENT_ERRORS.PAYMENT_LINK_NOT_FOUND);
}
