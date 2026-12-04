import { Inject, Injectable } from '@nestjs/common';

import type { CustomerPaymentQuote } from '@dakly/contracts/payments';

import { OrderAdvancesService } from '../orders/order-advances.service';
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
    @Inject(OrderAdvancesService) private readonly orders: OrderAdvancesService,
  ) {}

  async quote(code: string, ip: string): Promise<CustomerPaymentQuote> {
    await this.limitViews(ip);
    return this.quoteOpen(await this.openPaymentForCode(code));
  }

  async page(code: string, ip: string) {
    await this.limitViews(ip);
    const payment = await this.paymentForCode(code);
    const { isSandbox, status } = payment.intent;
    if (status === 'succeeded' || status === 'partially_refunded')
      return { state: 'paid', isSandbox } as const;
    if (status === 'refunded') return { state: 'refunded', isSandbox } as const;
    return {
      state: 'open',
      isSandbox,
      quote: await this.quoteOpen(await this.requireOpen(payment)),
    } as const;
  }

  private async limitViews(ip: string) {
    const ipKey = hashToken(ip).toString('hex');
    const limit = await this.limiter.consume(
      `customer-payment:quote:${ipKey}`,
      VIEWS_PER_IP_PER_MINUTE,
      60,
    );
    if (!limit.allowed)
      throw new AppError('PAYMENT_LINK_RATE_LIMITED', PAYMENT_ERRORS.PAYMENT_LINK_RATE_LIMITED);
  }

  private async quoteOpen({ storeId, intent }: OpenPayment): Promise<CustomerPaymentQuote> {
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

  async openPaymentForCode(code: string) {
    return this.requireOpen(await this.paymentForCode(code));
  }

  private async requireOpen(payment: CustomerPayment) {
    const open = requireOpenPayment(payment, this.clock.now());
    const { orderId } = open.intent;
    if (!orderId || !(await this.orders.hasAdvanceBreakdown(open.storeId, orderId)))
      throw paymentLinkNotFound();
    return open;
  }

  private async paymentForCode(code: string) {
    const location = await this.references.findByReference(code);
    if (!location) throw paymentLinkNotFound();
    const { store_id: storeId, payment_intent_id: intentId } = location;
    const intent = await this.payments.find(storeId, intentId);
    // This resolver also serves webhooks. A merchant reference alone grants no customer access.
    if (
      intent?.shortCode !== code ||
      intent.flow !== 'shop' ||
      intent.gateway !== 'nagad' ||
      !intent.orderId ||
      (intent.purpose !== 'order_advance' && intent.purpose !== 'order_full')
    )
      throw paymentLinkNotFound();

    return { storeId, intent };
  }
}

type CustomerPayment = {
  storeId: string;
  intent: NonNullable<Awaited<ReturnType<PaymentsRepository['find']>>>;
};

type OpenPayment = Omit<CustomerPayment, 'intent'> & {
  intent: CustomerPayment['intent'] & { status: 'created' | 'pending' };
};

function requireOpenPayment({ storeId, intent }: CustomerPayment, now: Date): OpenPayment {
  const { status } = intent;
  if (intent.voidedAt || intent.expiresAt <= now || (status !== 'created' && status !== 'pending'))
    throw paymentLinkNotFound();
  return { storeId, intent: { ...intent, status } };
}

export function paymentLinkNotFound() {
  return new AppError('PAYMENT_LINK_NOT_FOUND', PAYMENT_ERRORS.PAYMENT_LINK_NOT_FOUND);
}
