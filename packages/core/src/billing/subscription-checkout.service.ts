import { Inject, Injectable } from '@nestjs/common';

import { addSubscriptionVat } from '@dakly/contracts/billing';
import type {
  StartSubscriptionPayment,
  SubscriptionPaymentCheckout,
  SubscriptionPaymentTerms,
  SubscriptionUpgradeQuote,
} from '@dakly/contracts/payments';

import { BillingPaymentStartService } from '../payments/billing-payment-start.service';
import { PaymentsService } from '../payments/payments.service';
import { Clock } from '../platform/clock';
import { StoreTransaction } from '../platform/database/store-transaction';
import { MINUTE_MS } from '../platform/time';
import { StoreClosureService } from '../stores/store-closure.service';
import { billingError } from './billing.errors';
import { BillingRepository } from './billing.repository';
import {
  isOffered,
  matchesSubscriptionTerms,
  nextPeriodTerms,
  offeredPrice,
  renewalAmountPoisha,
} from './subscription-renewal';

type Subscription = NonNullable<Awaited<ReturnType<BillingRepository['lockForRenewal']>>>;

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
    @Inject(StoreClosureService) private readonly closures: StoreClosureService,
  ) {}

  previewUpgrade(storeId: string, planCode: string): Promise<SubscriptionUpgradeQuote> {
    return this.transaction.runLocked(storeId, async () => {
      const after = await this.requirePaymentWindow(storeId);
      const subscription = await this.repository.lockForRenewal(storeId);
      if (!subscription) throw billingError('SUBSCRIPTION_NOT_FOUND');
      const now = this.clock.now();
      const current = await this.upgradeQuote(storeId, subscription, planCode, now);
      const existing = await this.payments.subscriptionCheckout(storeId, now, after);
      if (!existing) {
        if (!current.amountPoisha) throw billingError('SUBSCRIPTION_UPGRADE_NOT_AVAILABLE');
        return current.preview;
      }
      existingRedirect(existing, current);
      const original = await this.upgradeQuote(storeId, subscription, planCode, existing.createdAt);
      const subtotalPoisha =
        existing.subscriptionTerms?.upgrade?.subtotalPoisha ??
        original.terms.upgrade.subtotalPoisha;
      return {
        ...original.preview,
        unusedCreditPoisha: original.preview.remainingPricePoisha - subtotalPoisha,
        amountPoisha: existing.amountPoisha,
        vatPoisha: existing.amountPoisha - subtotalPoisha,
      };
    });
  }

  async start(
    storeId: string,
    userId: string,
    { gateway, upgradePlanCode, maximumAmountPoisha }: StartSubscriptionPayment,
  ): Promise<SubscriptionPaymentCheckout> {
    this.payments.requireAvailableGateway(gateway);
    const reservation = await this.transaction.runLocked(storeId, async () => {
      const after = await this.requirePaymentWindow(storeId);
      const subscription = await this.repository.lockForRenewal(storeId);
      if (!subscription) throw billingError('SUBSCRIPTION_NOT_FOUND');
      const now = this.clock.now();
      const quote = upgradePlanCode
        ? await this.upgradeQuote(storeId, subscription, upgradePlanCode, now)
        : renewalQuote(subscription, now);
      const existing = await this.payments.subscriptionCheckout(storeId, now, after);
      const redirectUrl = existing ? existingRedirect(existing, quote) : undefined;
      if (
        maximumAmountPoisha !== undefined &&
        (existing?.amountPoisha ?? quote.amountPoisha) > maximumAmountPoisha
      )
        throw billingError('SUBSCRIPTION_UPGRADE_QUOTE_CHANGED');
      if (redirectUrl) return { kind: 'redirect', redirectUrl } as const;
      if (!quote.amountPoisha) throw billingError('SUBSCRIPTION_UPGRADE_NOT_AVAILABLE');
      const intent = await this.payments.create(
        storeId,
        {
          flow: 'billing',
          purpose: 'subscription',
          gateway,
          amountPoisha: quote.amountPoisha,
          expiresAt: quote.expiresAt,
        },
        userId,
        quote.terms,
      );
      return { kind: 'created', intentId: intent.id } as const;
    });
    if (reservation.kind === 'redirect') return { redirectUrl: reservation.redirectUrl };
    return this.openCheckout(storeId, reservation.intentId);
  }

  private async requirePaymentWindow(storeId: string) {
    const window = await this.closures.subscriptionPaymentWindow(storeId);
    if (!window.accepting) throw billingError('SUBSCRIPTION_CHECKOUT_STORE_CLOSING');
    return window.after;
  }

  private async upgradeQuote(storeId: string, subscription: Subscription, code: string, now: Date) {
    const { currentPeriodStart, currentPeriodEnd, billingCycle, coupon, couponEndsAt } =
      subscription;
    if (
      subscription.status !== 'active' ||
      subscription.isCancellationScheduled ||
      currentPeriodEnd <= now
    )
      throw billingError('SUBSCRIPTION_UPGRADE_NOT_AVAILABLE');
    const plan = await this.repository.findPlan(storeId, code);
    if (!plan || !isOffered(plan)) throw billingError('PLAN_NOT_FOUND');
    const pricePoisha = offeredPrice(plan, billingCycle);
    const currentCharge = renewalAmountPoisha(
      subscription.pricePoisha,
      coupon,
      couponEndsAt,
      currentPeriodStart,
    );
    const targetCharge = renewalAmountPoisha(pricePoisha, coupon, couponEndsAt, currentPeriodStart);
    if (
      plan.id === subscription.planId ||
      plan.monthlyPricePoisha <= subscription.plan.monthlyPricePoisha
    )
      throw billingError('SUBSCRIPTION_UPGRADE_NOT_AVAILABLE');
    const subtotalPoisha = remainingPriceDifference(
      targetCharge - currentCharge,
      currentPeriodStart,
      currentPeriodEnd,
      now,
    );
    const amountPoisha = addSubscriptionVat(subtotalPoisha);
    const remainingPricePoisha = remainingPriceDifference(
      targetCharge,
      currentPeriodStart,
      currentPeriodEnd,
      now,
    );
    return {
      amountPoisha,
      preview: {
        periodEnd: currentPeriodEnd.toISOString(),
        remainingPricePoisha,
        unusedCreditPoisha: remainingPricePoisha - subtotalPoisha,
        vatPoisha: amountPoisha - subtotalPoisha,
        amountPoisha,
      },
      expiresAt: new Date(Math.min(currentPeriodEnd.getTime(), now.getTime() + 15 * MINUTE_MS)),
      terms: {
        periodEnd: currentPeriodEnd.toISOString(),
        planId: plan.id,
        billingCycle,
        upgrade: { fromPlanId: subscription.planId, pricePoisha, subtotalPoisha },
      },
    };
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

function remainingPriceDifference(differencePoisha: number, start: Date, end: Date, now: Date) {
  const remaining = end.getTime() - now.getTime();
  const duration = end.getTime() - start.getTime();
  if (differencePoisha <= 0 || remaining <= 0 || duration < remaining) return 0;
  return Number((BigInt(differencePoisha) * BigInt(remaining)) / BigInt(duration));
}

function renewalQuote(subscription: Subscription, now: Date) {
  const terms = nextPeriodTerms(subscription);
  if (
    subscription.status === 'cancelled' ||
    subscription.isCancellationScheduled ||
    subscription.currentPeriodEnd > now ||
    terms.amountPoisha === 0
  )
    throw billingError('SUBSCRIPTION_PAYMENT_NOT_DUE');
  return {
    amountPoisha: addSubscriptionVat(terms.amountPoisha),
    expiresAt: new Date(now.getTime() + 15 * MINUTE_MS),
    terms: {
      periodEnd: subscription.currentPeriodEnd.toISOString(),
      planId: terms.planId,
      billingCycle: terms.billingCycle,
    },
  };
}

function existingRedirect(
  intent: NonNullable<Awaited<ReturnType<PaymentsService['subscriptionCheckout']>>>,
  { terms, amountPoisha }: { terms: SubscriptionPaymentTerms; amountPoisha: number },
) {
  const quoted = intent.subscriptionTerms;
  if (
    intent.status === 'pending' &&
    intent.redirectUrl &&
    quoted &&
    matchesSubscriptionTerms(quoted, new Date(terms.periodEnd), terms) &&
    (terms.upgrade
      ? quoted.upgrade?.fromPlanId === terms.upgrade.fromPlanId &&
        quoted.upgrade.pricePoisha === terms.upgrade.pricePoisha
      : !quoted.upgrade && intent.amountPoisha === amountPoisha)
  )
    return intent.redirectUrl;
  throw billingError('SUBSCRIPTION_PAYMENT_PENDING');
}
