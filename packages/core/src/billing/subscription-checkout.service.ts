import { Inject, Injectable } from '@nestjs/common';

import { addSubscriptionVat } from '@dakly/contracts/billing';
import type {
  StartSubscriptionPayment,
  SubscriptionPaymentCheckout,
} from '@dakly/contracts/payments';

import { BillingPaymentStartService } from '../payments/billing-payment-start.service';
import { PaymentsService } from '../payments/payments.service';
import { Clock } from '../platform/clock';
import { StoreTransaction } from '../platform/database/store-transaction';
import { MINUTE_MS } from '../platform/time';
import { billingError } from './billing.errors';
import { BillingRepository } from './billing.repository';
import { matchesSubscriptionTerms, nextPeriodTerms } from './subscription-renewal';

export const SUBSCRIPTION_CHECKOUT_ORIGIN = Symbol('SUBSCRIPTION_CHECKOUT_ORIGIN');

@Injectable()
export class SubscriptionCheckoutService {
  constructor(
    @Inject(BillingRepository) private readonly repository: BillingRepository,
    @Inject(PaymentsService) private readonly payments: PaymentsService,
    @Inject(BillingPaymentStartService) private readonly paymentStart: BillingPaymentStartService,
    @Inject(StoreTransaction) private readonly transaction: StoreTransaction,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(SUBSCRIPTION_CHECKOUT_ORIGIN) private readonly webOrigin: string,
  ) {}

  async start(
    storeId: string,
    userId: string,
    { gateway }: StartSubscriptionPayment,
  ): Promise<SubscriptionPaymentCheckout> {
    this.payments.requireAvailableGateway(gateway);
    const reservation = await this.transaction.run(storeId, async () => {
      const subscription = await this.repository.lockForRenewal(storeId);
      if (!subscription) throw billingError('SUBSCRIPTION_NOT_FOUND');
      const now = this.clock.now();
      const terms = nextPeriodTerms(subscription);
      if (
        subscription.status === 'cancelled' ||
        subscription.isCancellationScheduled ||
        subscription.currentPeriodEnd > now ||
        terms.amountPoisha === 0
      )
        throw billingError('SUBSCRIPTION_PAYMENT_NOT_DUE');
      const amountPoisha = addSubscriptionVat(terms.amountPoisha);
      const existing = await this.payments.subscriptionCheckout(storeId, now);
      if (existing)
        return {
          kind: 'redirect',
          redirectUrl: existingRedirect(
            existing,
            subscription.currentPeriodEnd,
            terms,
            amountPoisha,
          ),
        } as const;
      const intent = await this.payments.create(
        storeId,
        {
          flow: 'billing',
          purpose: 'subscription',
          gateway,
          amountPoisha,
          expiresAt: new Date(now.getTime() + 15 * MINUTE_MS),
        },
        userId,
        {
          periodEnd: subscription.currentPeriodEnd.toISOString(),
          planId: terms.planId,
          billingCycle: terms.billingCycle,
        },
      );
      return { kind: 'created', intentId: intent.id } as const;
    });
    if (reservation.kind === 'redirect') return { redirectUrl: reservation.redirectUrl };
    return this.openCheckout(storeId, reservation.intentId);
  }

  private async openCheckout(storeId: string, intentId: string) {
    try {
      const redirectUrl = await this.paymentStart.start(
        storeId,
        intentId,
        new URL('/billing', this.webOrigin).href,
      );
      return { redirectUrl };
    } catch (error) {
      await this.payments.abandonSubscriptionCheckout(storeId, intentId);
      throw error;
    }
  }
}

function existingRedirect(
  intent: NonNullable<Awaited<ReturnType<PaymentsService['subscriptionCheckout']>>>,
  periodEnd: Date,
  terms: ReturnType<typeof nextPeriodTerms>,
  amountPoisha: number,
) {
  if (
    intent.status === 'pending' &&
    intent.redirectUrl &&
    intent.subscriptionTerms &&
    intent.amountPoisha === amountPoisha &&
    matchesSubscriptionTerms(intent.subscriptionTerms, periodEnd, terms)
  )
    return intent.redirectUrl;
  throw billingError('SUBSCRIPTION_PAYMENT_PENDING');
}
