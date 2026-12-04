import { Inject, Injectable, Logger } from '@nestjs/common';

import { addSubscriptionVat } from '@dakly/contracts/billing';
import type { DaklyEvent } from '@dakly/contracts/events/dakly-event';
import type { SubscriptionPaymentTerms } from '@dakly/contracts/payments';

import { StaffAlertsService } from '../admin/staff-alerts.service';
import { InvoicesService } from '../invoices/invoices.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PaymentsService } from '../payments/payments.service';
import { Clock } from '../platform/clock';
import { StoreTransaction } from '../platform/database/store-transaction';
import { OutboxService } from '../platform/outbox/outbox.service';
import { StoreClosureService } from '../stores/store-closure.service';
import { BillingRepository } from './billing.repository';
import {
  DUNNING_DAYS,
  dunningStepAt,
  matchesSubscriptionTerms,
  nextPeriodEnd,
  nextPeriodTerms,
} from './subscription-renewal';

type Subscription = NonNullable<Awaited<ReturnType<BillingRepository['lockForRenewal']>>>;
type PaidSubscription = NonNullable<
  Awaited<ReturnType<PaymentsService['succeededSubscriptionPayment']>>
>;
type DunningEvent = Extract<
  DaklyEvent,
  { type: 'subscription.past_due' | 'subscription.read_only' }
>;

@Injectable()
export class SubscriptionRenewalService {
  constructor(
    @Inject(BillingRepository) private readonly repository: BillingRepository,
    @Inject(PaymentsService) private readonly payments: PaymentsService,
    @Inject(StoreTransaction) private readonly transaction: StoreTransaction,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(OutboxService) private readonly outbox: OutboxService,
    @Inject(StaffAlertsService) private readonly alerts: StaffAlertsService,
    @Inject(InvoicesService) private readonly invoices: InvoicesService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
    @Inject(StoreClosureService) private readonly closures: StoreClosureService,
  ) {}

  private readonly logger = new Logger(SubscriptionRenewalService.name);

  // Run daily and again whenever a store is due. A free plan rolls over by itself; a paid one
  // waits for a payment, and the dunning steps count the days it stays unpaid.
  renew(storeId: string) {
    return this.transaction.run(storeId, async () => {
      const subscription = await this.repository.lockForRenewal(storeId);
      if (!subscription) return;
      const now = this.clock.now();
      if (subscription.status === 'past_due')
        return this.advanceDunning(storeId, subscription, now);
      const isRenewing = subscription.status === 'active' || subscription.status === 'trialing';
      if (!isRenewing || subscription.currentPeriodEnd > now) return;
      if (subscription.isCancellationScheduled)
        return this.repository.updateSubscription(storeId, { status: 'cancelled', updatedAt: now });
      if (nextPeriodTerms(subscription).amountPoisha === 0)
        return this.startNextPeriod({
          storeId,
          subscription,
          start: subscription.currentPeriodEnd,
          now,
        });
      const dueAt = subscription.currentPeriodEnd;
      await this.repository.updateSubscription(storeId, {
        status: 'past_due',
        pastDueSince: dueAt,
        renewalAttempts: 0,
        nextRenewalAttemptAt: dunningStepAt(dueAt, 0),
        updatedAt: now,
      });
      await this.publishDunning(dueAt, {
        type: 'subscription.past_due',
        storeId,
        occurredAt: now.toISOString(),
        payload: { subscriptionId: subscription.id, attempt: 0 },
      });
    });
  }

  // A paid plan payment starts the next period at once and ends any past-due or read-only state.
  // A payment below the price cannot start a period, but the shop has paid: staff are told so
  // they can settle it by hand, and the job ends instead of retrying.
  async applyPayment(storeId: string, intentId: string) {
    const payment = await this.payments.succeededSubscriptionPayment(storeId, intentId);
    if (!payment || payment.invoiceId) return;
    const shortfall = await this.transaction.runLocked(storeId, async () => {
      const subscription = await this.repository.lockForRenewal(storeId);
      if (!subscription || subscription.lastPaymentIntentId === intentId) return;
      // Recheck after the subscription lock in case another worker already applied it.
      const verified = await this.payments.succeededSubscriptionPayment(storeId, intentId);
      if (!verified || verified.invoiceId) return;
      const window = await this.closures.subscriptionPaymentWindow(storeId);
      if (!window.accepting || (window.after && verified.createdAt <= window.after))
        return { blockedByClosure: true } as const;
      const quoted = verified.subscriptionTerms;
      if (quoted?.upgrade) {
        return this.applyUpgrade({
          storeId,
          intentId,
          subscription,
          payment: verified,
          terms: { ...quoted, upgrade: quoted.upgrade },
        });
      }
      return this.applyRenewal(storeId, intentId, subscription, verified);
    });
    if (shortfall && 'blockedByClosure' in shortfall) {
      await this.alerts.notify(
        `subscription-closure-${intentId}`,
        `A plan payment was verified for a closed shop or an earlier checkout. Store ${storeId}, payment ${intentId}. Reconcile it by hand.`,
      );
    } else if (shortfall?.stale) {
      await this.alerts.notify(
        `subscription-stale-${intentId}`,
        `A paid plan checkout no longer matches the subscription. Store ${storeId}, payment ${intentId}. Settle it by hand.`,
      );
    } else if (shortfall) {
      await this.reportUnderpayment(storeId, intentId, shortfall);
    }
  }

  private async applyRenewal(
    storeId: string,
    intentId: string,
    subscription: Subscription,
    payment: PaidSubscription,
  ) {
    if (subscription.status === 'cancelled')
      return payment.subscriptionTerms ? ({ stale: true } as const) : undefined;
    const terms = nextPeriodTerms(subscription);
    const dueAmountPoisha = addSubscriptionVat(terms.amountPoisha);
    if (isStalePayment(subscription, payment, terms, dueAmountPoisha))
      return { stale: true } as const;
    if (payment.amountPoisha < dueAmountPoisha)
      return {
        stale: false,
        paidPoisha: payment.amountPoisha,
        duePoisha: dueAmountPoisha,
      } as const;
    const now = this.clock.now();
    const start = subscription.currentPeriodEnd > now ? subscription.currentPeriodEnd : now;
    await this.startNextPeriod({ storeId, subscription, start, now, intentId });
    const invoiceId = await this.invoices.issuePaidSubscriptionInvoice(storeId, {
      planId: terms.planId,
      billingCycle: terms.billingCycle,
      periodStart: start,
      periodEnd: nextPeriodEnd(start, terms.billingCycle),
      subtotalPoisha: terms.amountPoisha,
      vatPoisha: dueAmountPoisha - terms.amountPoisha,
      paymentGateway: payment.gateway,
    });
    await this.payments.linkSubscriptionInvoice(storeId, intentId, invoiceId);
  }

  private async applyUpgrade({
    storeId,
    intentId,
    subscription,
    payment,
    terms,
  }: {
    storeId: string;
    intentId: string;
    subscription: Subscription;
    payment: PaidSubscription;
    terms: SubscriptionPaymentTerms & { upgrade: NonNullable<SubscriptionPaymentTerms['upgrade']> };
  }) {
    const { planId, billingCycle, upgrade } = terms;
    const paidAt = payment.succeededAt;
    if (
      subscription.status === 'cancelled' ||
      !paidAt ||
      subscription.currentPeriodEnd <= paidAt ||
      !matchesSubscriptionTerms(terms, subscription.currentPeriodEnd, {
        planId,
        billingCycle: subscription.billingCycle,
      }) ||
      subscription.planId !== upgrade.fromPlanId ||
      addSubscriptionVat(upgrade.subtotalPoisha) !== payment.amountPoisha
    ) {
      await this.payments.flagSubscriptionUpgradeForReview(storeId, intentId);
      return { stale: true } as const;
    }
    await this.repository.updateSubscription(storeId, {
      planId,
      currentPeriodPricePoisha: upgrade.pricePoisha,
      ...(subscription.pendingPlan?.id === planId && { pendingPlanId: null }),
      pendingPricePoisha: null,
      priceChangeNotifiedAt: null,
      priceChangeStartsAt: null,
      lastPaymentIntentId: intentId,
      updatedAt: this.clock.now(),
    });
    const invoiceId = await this.invoices.issuePaidSubscriptionInvoice(storeId, {
      planId,
      billingCycle,
      periodStart: paidAt,
      periodEnd: subscription.currentPeriodEnd,
      subtotalPoisha: upgrade.subtotalPoisha,
      vatPoisha: payment.amountPoisha - upgrade.subtotalPoisha,
      paymentGateway: payment.gateway,
    });
    await this.payments.linkSubscriptionInvoice(storeId, intentId, invoiceId);
  }

  private async reportUnderpayment(
    storeId: string,
    intentId: string,
    { paidPoisha, duePoisha }: { paidPoisha: number; duePoisha: number },
  ) {
    this.logger.warn(`Plan payment ${intentId} is below the price for store ${storeId}`);
    const text = `A plan payment is below the price and was not applied. Store ${storeId}, payment ${intentId}: paid ${paidPoisha} poisha, due ${duePoisha} poisha. Settle it by hand.`;
    await this.alerts.notify(`subscription-underpaid-${intentId}`, text);
  }

  private async advanceDunning(storeId: string, subscription: Subscription, now: Date) {
    const { pastDueSince, nextRenewalAttemptAt, renewalAttempts: step } = subscription;
    if (!pastDueSince || !nextRenewalAttemptAt || nextRenewalAttemptAt > now) return;
    const isReadOnlyStep = step === DUNNING_DAYS.length - 1;
    await this.repository.updateSubscription(storeId, {
      status: isReadOnlyStep ? 'read_only' : 'past_due',
      readOnlySince: isReadOnlyStep ? now : undefined,
      renewalAttempts: step + 1,
      nextRenewalAttemptAt: dunningStepAt(pastDueSince, step + 1),
      updatedAt: now,
    });
    const occurredAt = now.toISOString();
    await this.publishDunning(
      pastDueSince,
      isReadOnlyStep
        ? {
            type: 'subscription.read_only',
            storeId,
            occurredAt,
            payload: { subscriptionId: subscription.id },
          }
        : {
            type: 'subscription.past_due',
            storeId,
            occurredAt,
            payload: { subscriptionId: subscription.id, attempt: step + 1 },
          },
    );
  }

  private async publishDunning(dueAt: Date, event: DunningEvent) {
    await this.publish(event);
    const isReadOnly = event.type === 'subscription.read_only';
    const step = isReadOnly ? 'read-only' : event.payload.attempt;
    await this.notifications.notifyOwner(event.storeId, {
      type: event.type,
      category: 'billing',
      dedupeKey: `subscription:${event.payload.subscriptionId}:${dueAt.toISOString()}:${step}`,
      title: isReadOnly ? 'Your shop is read-only' : 'Your plan payment is due',
      body: isReadOnly
        ? 'Pay with Nagad to resume sending, posting and automation.'
        : 'Open Billing to pay for your next period with Nagad.',
      actionUrl: '/billing',
    });
  }

  private async startNextPeriod({
    storeId,
    subscription,
    start,
    now,
    intentId,
  }: {
    storeId: string;
    subscription: Subscription;
    start: Date;
    now: Date;
    intentId?: string;
  }) {
    const { planId, billingCycle, pricePoisha, hasPendingChange } = nextPeriodTerms(subscription);
    await this.repository.updateSubscription(storeId, {
      status: 'active',
      planId,
      billingCycle,
      currentPeriodPricePoisha: pricePoisha,
      ...(hasPendingChange && {
        pendingPlanId: null,
        pendingBillingCycle: null,
        pendingPricePoisha: null,
        priceChangeNotifiedAt: null,
        priceChangeStartsAt: null,
      }),
      trialEndsAt: null,
      currentPeriodStart: start,
      currentPeriodEnd: nextPeriodEnd(start, billingCycle),
      pastDueSince: null,
      renewalAttempts: 0,
      nextRenewalAttemptAt: null,
      readOnlySince: null,
      ...(intentId && { lastPaymentIntentId: intentId }),
      updatedAt: now,
    });
    await this.publish({
      type: 'subscription.renewed',
      storeId,
      occurredAt: now.toISOString(),
      payload: { subscriptionId: subscription.id },
    });
  }

  private publish(event: Extract<DaklyEvent, { type: `subscription.${string}` }>) {
    return this.outbox.publish(event);
  }
}

function isStalePayment(
  subscription: Subscription,
  payment: PaidSubscription,
  terms: ReturnType<typeof nextPeriodTerms>,
  dueAmountPoisha: number,
) {
  return (
    payment.subscriptionTerms &&
    (subscription.isCancellationScheduled ||
      !matchesSubscriptionTerms(payment.subscriptionTerms, subscription.currentPeriodEnd, terms) ||
      payment.amountPoisha !== dueAmountPoisha)
  );
}
