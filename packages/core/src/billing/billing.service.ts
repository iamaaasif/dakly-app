import { Inject, Injectable } from '@nestjs/common';

import type {
  AdminPlan,
  CreatePlanInput,
  RetirePlanInput,
  UpdatePlanAiCreditsInput,
  UpdatePlanInput,
} from '@dakly/contracts/admin-plans';
import {
  addSubscriptionVat,
  type PlanChangeResult,
  type PublicPlan,
  type UsageUnit,
  type billingCycles,
} from '@dakly/contracts/billing';
import type { aiCreditsLimit } from '@dakly/contracts/plan-pricing';

import { AuditService } from '../audit/audit.service';
import { Clock } from '../platform/clock';
import { StoreTransaction } from '../platform/database/store-transaction';
import { DAY_MS, MINUTE_MS } from '../platform/time';
import { billingError } from './billing.errors';
import { BillingRepository } from './billing.repository';
import { isOffered, nextPeriodEnd, offeredPrice, priceForCycle } from './subscription-renewal';

const READ_ONLY_RECHECK_MS = 5 * MINUTE_MS;

@Injectable()
export class BillingService {
  constructor(
    @Inject(BillingRepository) private readonly repository: BillingRepository,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(StoreTransaction) private readonly transaction: StoreTransaction,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async publicPlans(): Promise<PublicPlan[]> {
    return (await this.repository.publicPlans()).map(
      ({ code, name, monthlyPricePoisha, trialDays, limits }) => ({
        code,
        name,
        monthlyPricePoisha,
        quarterlyPricePoisha: priceForCycle({ monthlyPricePoisha }, 'quarterly'),
        yearlyPricePoisha: priceForCycle({ monthlyPricePoisha }, 'yearly'),
        trialDays,
        limits,
      }),
    );
  }

  async catalogue(): Promise<AdminPlan[]> {
    return (await this.repository.allPlans()).map(toAdminPlan);
  }

  async updatePlan(input: {
    auditId: string;
    staffUserId: string;
    code: string;
    change: UpdatePlanInput | UpdatePlanAiCreditsInput;
    ip: string;
  }): Promise<AdminPlan> {
    return toAdminPlan(await this.repository.updatePlan({ ...input, now: this.clock.now() }));
  }

  async createPlan(input: {
    id: string;
    auditId: string;
    staffUserId: string;
    change: CreatePlanInput;
    ip: string;
  }): Promise<AdminPlan> {
    return toAdminPlan(await this.repository.createPlan(input));
  }

  async retirePlan(input: {
    auditId: string;
    staffUserId: string;
    code: string;
    change: RetirePlanInput;
    ip: string;
  }): Promise<AdminPlan> {
    return toAdminPlan(await this.repository.retirePlan({ ...input, now: this.clock.now() }));
  }

  async seatLimit(storeId: string): Promise<number> {
    return (await this.repository.currentLimits(storeId))?.seats ?? 0;
  }

  // Content credits one AI reply draft costs once the plan's free drafts for the month are used.
  // A plan that does not set it charges one; 0 keeps every draft free.
  async replyDraftCredits(storeId: string): Promise<number> {
    return (await this.repository.currentLimits(storeId))?.ai_reply_draft_credits ?? 1;
  }

  // Only the base plan's limits count; add-ons carry no allowance until their purchase flow exists.
  async currentAllowance(storeId: string, limitName: UsageUnit | typeof aiCreditsLimit) {
    const period = await this.repository.currentPeriod(storeId);
    if (!period) throw billingError('SUBSCRIPTION_NOT_FOUND');
    return {
      allowance: period.limits[limitName] ?? 0,
      periodStart: period.currentPeriodStart,
      periodEnd: period.currentPeriodEnd,
    };
  }

  async currentSubscription(storeId: string) {
    const subscription = await this.repository.currentSubscription(storeId);
    if (!subscription) throw billingError('SUBSCRIPTION_NOT_FOUND');
    return subscription;
  }

  // Plan and cycle changes start with the next bill: the renewal reads pendingPlanId and
  // pendingBillingCycle, so nothing is charged or switched today. Choosing the current plan and
  // cycle again cancels a change that was waiting. Leaving the cycle out keeps the one in place.
  schedulePlanChange(
    storeId: string,
    userId: string,
    input: { planCode: string; billingCycle?: (typeof billingCycles)[number] },
  ): Promise<PlanChangeResult> {
    return this.transaction.run(storeId, async () => {
      const subscription = await this.currentSubscription(storeId);
      const { subscriptionId, change } = await this.applyScheduledPlan(
        storeId,
        subscription,
        input,
      );
      await this.record(storeId, userId, subscriptionId, 'subscription.plan_change_scheduled');
      return change;
    });
  }

  async shopBillingSubscription(storeId: string) {
    const row = await this.repository.currentSubscription(storeId);
    if (!row) return null;
    return {
      planCode: row.planCode,
      planName: row.planName,
      status: row.status,
      billingCycle: row.billingCycle,
      pricePoisha: row.pricePoisha,
      currentPeriodStart: row.currentPeriodStart.toISOString(),
      currentPeriodEnd: row.currentPeriodEnd.toISOString(),
      trialEndsAt: row.trialEndsAt?.toISOString() ?? null,
      pendingPlanName: row.pendingPlanName,
      pendingBillingCycle: row.pendingBillingCycle,
      isCancellationScheduled: row.isCancellationScheduled,
    };
  }

  async scheduleStaffPlanChange(
    storeId: string,
    planCode: string,
    beforeChange: (id: string, change: PlanChangeResult) => Promise<void>,
  ): Promise<void> {
    await this.transaction.run(storeId, async () => {
      const subscription = await this.repository.lockForRenewal(storeId);
      if (!subscription) throw billingError('SUBSCRIPTION_NOT_FOUND');
      if (subscription.status === 'cancelled' || subscription.isCancellationScheduled)
        throw billingError('SUBSCRIPTION_PLAN_CHANGE_NOT_ALLOWED');
      const current = await this.currentSubscription(storeId);
      if (current.pendingPlanCode === planCode) throw billingError('PLAN_UNCHANGED');
      await this.applyScheduledPlan(storeId, current, { planCode }, beforeChange);
    });
  }

  async extendStaffTrial(
    storeId: string,
    trialEndsAt: Date,
    beforeChange: (id: string, previous: Date, next: Date) => Promise<void>,
  ): Promise<void> {
    await this.transaction.run(storeId, async () => {
      const subscription = await this.repository.lockForRenewal(storeId);
      if (!subscription) throw billingError('SUBSCRIPTION_NOT_FOUND');
      const now = this.clock.now();
      if (
        subscription.status !== 'trialing' ||
        subscription.isCancellationScheduled ||
        trialEndsAt <= now ||
        trialEndsAt <= subscription.currentPeriodEnd
      )
        throw billingError('SUBSCRIPTION_TRIAL_EXTENSION_INVALID');
      await beforeChange(subscription.id, subscription.currentPeriodEnd, trialEndsAt);
      await this.repository.updateSubscription(storeId, {
        trialEndsAt,
        currentPeriodEnd: trialEndsAt,
        updatedAt: now,
      });
    });
  }

  private async applyScheduledPlan(
    storeId: string,
    subscription: Awaited<ReturnType<BillingService['currentSubscription']>>,
    input: { planCode: string; billingCycle?: (typeof billingCycles)[number] },
    beforeChange?: (id: string, change: PlanChangeResult) => Promise<void>,
  ) {
    const plan = await this.findOfferedPlan(storeId, input.planCode);
    const cycle = input.billingCycle ?? scheduledCycle(subscription);
    const pendingBillingCycle = cycle === subscription.billingCycle ? null : cycle;
    if (isUnchanged(subscription, plan.id, pendingBillingCycle))
      throw billingError('PLAN_UNCHANGED');
    const price = offeredPrice(plan, cycle);
    const pendingPlanId = plan.id === subscription.planId ? null : plan.id;
    const hasChange = pendingPlanId !== null || pendingBillingCycle !== null;
    const change: PlanChangeResult = {
      pendingPlanCode: pendingPlanId ? plan.code : null,
      pendingBillingCycle,
      effectiveAt: subscription.currentPeriodEnd.toISOString(),
      nextBillPoisha: addSubscriptionVat(hasChange ? price : subscription.pricePoisha),
    };
    await beforeChange?.(subscription.id, change);
    await this.repository.updateSubscription(storeId, {
      pendingPlanId,
      pendingBillingCycle,
      updatedAt: this.clock.now(),
    });
    return { subscriptionId: subscription.id, change };
  }

  setCancellation(storeId: string, userId: string, isScheduled: boolean): Promise<void> {
    return this.transaction.run(storeId, async () => {
      const subscription = await this.currentSubscription(storeId);
      await this.repository.updateSubscription(storeId, {
        isCancellationScheduled: isScheduled,
        updatedAt: this.clock.now(),
      });
      const action = isScheduled
        ? 'subscription.cancellation_scheduled'
        : 'subscription.cancellation_removed';
      await this.record(storeId, userId, subscription.id, action);
    });
  }

  private record(storeId: string, userId: string, subscriptionId: string, action: string) {
    return this.audit.record(storeId, {
      actor: { kind: 'user', userId },
      action,
      entityType: 'subscription',
      entityId: subscriptionId,
    });
  }

  async isReadOnly(storeId: string): Promise<boolean> {
    return (await this.repository.subscriptionStatus(storeId)) === 'read_only';
  }

  // Reading stays open; anything that sends, posts or automates calls this first.
  async assertWritable(storeId: string): Promise<void> {
    if (await this.isReadOnly(storeId)) throw billingError('STORE_READ_ONLY');
  }

  // Background work waits and tries again, so it resumes as soon as the plan is paid.
  async deferIfReadOnly(storeId: string): Promise<{ delayUntil: number } | undefined> {
    if (!(await this.isReadOnly(storeId))) return undefined;
    return { delayUntil: this.clock.now().getTime() + READ_ONLY_RECHECK_MS };
  }

  // Closing the business stops billing at once. Read only keeps renewals, dunning and sends off, and the
  // Owner picks a plan again if support reopens the store.
  async stopForClosure(storeId: string): Promise<void> {
    const now = this.clock.now();
    // A store that was already read only keeps the date it first became read only.
    const wasReadOnly = await this.isReadOnly(storeId);
    await this.repository.updateSubscription(storeId, {
      status: 'read_only',
      ...(!wasReadOnly && { readOnlySince: now }),
      nextRenewalAttemptAt: null,
      updatedAt: now,
    });
  }

  private async findOfferedPlan(storeId: string, code: string) {
    const plan = await this.repository.findPlan(storeId, code);
    if (!plan || !isOffered(plan)) throw billingError('PLAN_NOT_FOUND');
    return plan;
  }

  async startPlan(storeId: string, code: string, cycle: (typeof billingCycles)[number]) {
    const plan = await this.findOfferedPlan(storeId, code);
    const price = offeredPrice(plan, cycle);
    if (price > 0 && plan.trialDays === 0) throw billingError('PLAN_NEEDS_PAYMENT');
    const now = this.clock.now();
    const trialEndsAt = price > 0 ? new Date(now.getTime() + plan.trialDays * DAY_MS) : null;
    return this.repository.insertSubscription(storeId, {
      planId: plan.id,
      billingCycle: cycle,
      status: trialEndsAt ? 'trialing' : 'active',
      currentPeriodPricePoisha: price,
      trialEndsAt,
      currentPeriodStart: now,
      currentPeriodEnd: trialEndsAt ?? nextPeriodEnd(now, cycle),
    });
  }
}

function scheduledCycle(subscription: {
  billingCycle: (typeof billingCycles)[number];
  pendingBillingCycle: (typeof billingCycles)[number] | null;
}) {
  return subscription.pendingBillingCycle ?? subscription.billingCycle;
}

function isUnchanged(
  subscription: {
    planId: string;
    pendingPlanName: string | null;
    pendingBillingCycle: string | null;
  },
  planId: string,
  pendingBillingCycle: string | null,
) {
  return (
    planId === subscription.planId &&
    !subscription.pendingPlanName &&
    pendingBillingCycle === subscription.pendingBillingCycle
  );
}

function toAdminPlan(plan: Awaited<ReturnType<BillingRepository['allPlans']>>[number]): AdminPlan {
  return {
    code: plan.code,
    kind: plan.kind,
    name: plan.name,
    trialDays: plan.trialDays,
    monthlyPricePoisha: plan.monthlyPricePoisha,
    yearlyPricePoisha: plan.yearlyPricePoisha,
    limits: plan.limits,
    isPublic: plan.isPublic,
    retiredAt: plan.retiredAt?.toISOString() ?? null,
    updatedAt: plan.updatedAt.toISOString(),
  };
}
