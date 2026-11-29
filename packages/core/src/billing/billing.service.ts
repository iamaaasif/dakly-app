import { Inject, Injectable } from '@nestjs/common';

import type {
  AdminPlan,
  CreatePlanInput,
  RetirePlanInput,
  UpdatePlanInput,
} from '@dakly/contracts/admin-plans';
import type { PublicPlan, UsageUnit, billingCycles } from '@dakly/contracts/billing';

import { AuditService } from '../audit/audit.service';
import { Clock } from '../platform/clock';
import { StoreTransaction } from '../platform/database/store-transaction';
import { DAY_MS, MINUTE_MS } from '../platform/time';
import { billingError } from './billing.errors';
import { BillingRepository } from './billing.repository';
import { nextPeriodEnd } from './subscription-renewal';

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
      ({ code, name, monthlyPricePoisha, yearlyPricePoisha, trialDays, limits }) => ({
        code,
        name,
        monthlyPricePoisha,
        yearlyPricePoisha,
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
    change: UpdatePlanInput;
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
  async currentAllowance(storeId: string, unit: UsageUnit) {
    const period = await this.repository.currentPeriod(storeId);
    if (!period) throw billingError('SUBSCRIPTION_NOT_FOUND');
    return {
      allowance: period.limits[unit] ?? 0,
      periodStart: period.currentPeriodStart,
      periodEnd: period.currentPeriodEnd,
    };
  }

  async currentSubscription(storeId: string) {
    const subscription = await this.repository.currentSubscription(storeId);
    if (!subscription) throw billingError('SUBSCRIPTION_NOT_FOUND');
    return subscription;
  }

  // Plan changes start with the next bill: the renewal reads pendingPlanId, so nothing is charged
  // or switched today. Choosing the current plan again cancels a change that was waiting.
  schedulePlanChange(storeId: string, userId: string, code: string): Promise<void> {
    return this.transaction.run(storeId, async () => {
      const subscription = await this.currentSubscription(storeId);
      const plan = await this.repository.findPlan(storeId, code);
      if (!plan || !isOffered(plan)) throw billingError('PLAN_NOT_FOUND');
      if (plan.id === subscription.planId && !subscription.pendingPlanName)
        throw billingError('PLAN_UNCHANGED');
      await this.repository.updateSubscription(storeId, {
        pendingPlanId: plan.id === subscription.planId ? null : plan.id,
        updatedAt: this.clock.now(),
      });
      await this.record(storeId, userId, subscription.id, 'subscription.plan_change_scheduled');
    });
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

  async startPlan(storeId: string, code: string, cycle: (typeof billingCycles)[number]) {
    const plan = await this.repository.findPlan(storeId, code);
    if (!plan || !isOffered(plan)) throw billingError('PLAN_NOT_FOUND');
    const price = cycle === 'monthly' ? plan.monthlyPricePoisha : plan.yearlyPricePoisha;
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

function isOffered(plan: { kind: string; isPublic: boolean; retiredAt: Date | null }) {
  return plan.kind === 'plan' && plan.isPublic && plan.retiredAt === null;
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
