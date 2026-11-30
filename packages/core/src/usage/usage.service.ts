import { Inject, Injectable } from '@nestjs/common';

import type { AiCredits, AiUsage, AiUsageType, UsageUnit } from '@dakly/contracts/billing';
import { aiUsageTypes } from '@dakly/contracts/billing';
import { aiCreditsLimit, aiCreditWeights } from '@dakly/contracts/plan-pricing';

import { AiCreditPoolService } from '../ai-credits/ai-credit-pool.service';
import { BillingService } from '../billing/billing.service';
import { NotificationsService } from '../notifications/notifications.service';
import { StoreTransaction } from '../platform/database/store-transaction';
import { usageError } from './usage.errors';
import { type UsageEvent, UsageRepository } from './usage.repository';

export type ConsumeUsageInput = { unit: UsageUnit; quantity: number; reference: string };

const creditUnits = ['ai_conversation', 'ai_content', 'ai_ask', 'ai_scan'] as const;
const chatKinds: Record<string, AiUsageType> = {
  'ai-window': 'chat_reply',
  photo: 'photo',
  voice: 'voice',
  ad: 'ad_photo',
};
// The design has no row for Ask Dakly answers or Khata pages, so both count under Other until the
// product decides where they belong. This is the one place that mapping lives.
const otherUnitTypes: Partial<Record<UsageUnit, AiUsageType>> = {
  ai_content: 'content',
  ai_ask: 'other',
  ai_scan: 'other',
};
// Answer polish is also paid from the free reply drafts, so it counts under either unit.
function usageType(unit: UsageUnit, kind: string): AiUsageType | undefined {
  if (kind === 'polish') return 'answer_polish';
  if (unit === 'ai_conversation') return chatKinds[kind] ?? 'other';
  return otherUnitTypes[unit];
}
// Units drawn from the plan's one AI credits limit, and then from purchased credits. Free reply
// drafts are not in the pool, so they stop at their own allowance.
type PooledUnit = keyof typeof aiCreditWeights;
function isPooled(unit: UsageUnit): unit is PooledUnit {
  return unit in aiCreditWeights;
}

// Units of a request the plan cannot cover, and the credits they take from the purchased pool. For a
// pooled unit, allowance is the units already used plus the units the plan credits still pay for.
function splitAllowance(unit: UsageUnit, used: number, allowance: number, quantity: number) {
  const overflowUnits = quantity - Math.min(quantity, Math.max(0, allowance - used));
  return { overflowUnits, credits: isPooled(unit) ? overflowUnits * aiCreditWeights[unit] : 0 };
}
// Purchased credits are spent under the same lock as the plan credits they follow.
const lockNames = (unit: UsageUnit) => (isPooled(unit) ? aiCreditsLimit : unit);
const PURGE_BATCH = 5000;
const thresholdPercents = [80, 100] as const;

@Injectable()
export class UsageService {
  constructor(
    @Inject(UsageRepository) private readonly repository: UsageRepository,
    @Inject(StoreTransaction) private readonly transaction: StoreTransaction,
    @Inject(BillingService) private readonly billing: BillingService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
    @Inject(AiCreditPoolService) private readonly pool: AiCreditPoolService,
  ) {}

  async hasAllowance(storeId: string, unit: UsageUnit, quantity: number): Promise<boolean> {
    const { allowance, used } = await this.currentUsage(storeId, unit);
    const { overflowUnits, credits } = splitAllowance(unit, used, allowance, quantity);
    if (overflowUnits === 0) return true;
    return credits > 0 && (await this.pool.balance(storeId)) >= credits;
  }

  async remaining(storeId: string, unit: UsageUnit): Promise<number> {
    const { allowance, used } = await this.currentUsage(storeId, unit);
    return Math.max(0, allowance - used);
  }

  async summary(storeId: string, unit: UsageUnit) {
    const { allowance, periodEnd, used } = await this.currentUsage(storeId, unit);
    return { allowance, remaining: Math.max(0, allowance - used), periodEnd };
  }

  async aiUsage(storeId: string): Promise<AiUsage> {
    const credits: AiUsage['credits'] = [];
    for (const key of creditUnits) {
      const { allowance, used } = await this.currentUsage(storeId, key);
      credits.push({ key, used, allowance });
    }
    const { period, periodEnd } = await this.creditPlan(storeId);
    const aiCredits = await this.aiCredits(storeId, periodEnd);
    const rows = await this.repository.periodTotalsByKind(storeId, period);
    const totals = new Map<AiUsageType, number>();
    for (const { unit, kind, total } of rows) {
      const type = usageType(unit, kind);
      if (type) totals.set(type, (totals.get(type) ?? 0) + total);
    }
    return {
      periodStart: new Date(period).toISOString(),
      periodEnd: periodEnd.toISOString(),
      credits,
      breakdown: aiUsageTypes.map((type) => ({ type, used: totals.get(type) ?? 0 })),
      aiCredits,
    };
  }

  // The plan side is the plan's one ai_credits limit less what chat, Ask, content and scans took at
  // their weights.
  async aiCredits(storeId: string, planResetsAt: Date): Promise<AiCredits> {
    const { allowance: planAllowance, usedCredits } = await this.creditPlan(storeId);
    const fromPlan = Math.max(0, planAllowance - usedCredits);
    const purchased = await this.pool.balance(storeId);
    return {
      total: fromPlan + purchased,
      fromPlan,
      purchased,
      planAllowance,
      planResetsAt: planResetsAt.toISOString(),
    };
  }

  async isConsumed(storeId: string, unit: UsageUnit, reference: string): Promise<boolean> {
    return (await this.repository.findByReference(storeId, unit, reference)) !== undefined;
  }

  consume(storeId: string, { unit, quantity, reference }: ConsumeUsageInput): Promise<UsageEvent> {
    return this.transaction.run(storeId, async () => {
      await this.repository.lockUnit(storeId, lockNames(unit));
      const earlier = await this.repository.findByReference(storeId, unit, reference);
      if (earlier) return earlier;
      const { allowance, period, used } = await this.currentUsage(storeId, unit);
      const { overflowUnits, credits } = splitAllowance(unit, used, allowance, quantity);
      // Event and spend are one transaction, and the ledger key repeats the usage reference, so a
      // retry never charges twice and a failed spend leaves no event.
      if (overflowUnits > 0 && !(await this.spendPurchased(storeId, unit, reference, credits)))
        throw usageError('USAGE_ALLOWANCE_EXCEEDED');
      const event = await this.repository.insert(storeId, {
        unit,
        quantity,
        source: overflowUnits > 0 ? 'top_up' : 'allowance',
        reference,
        periodStart: period,
      });
      await this.notifyThresholds(storeId, unit, quantity, period);
      return event;
    });
  }

  private spendPurchased(storeId: string, unit: UsageUnit, reference: string, credits: number) {
    return credits > 0 && this.pool.spend(storeId, credits, `usage:${unit}:${reference}`);
  }

  private async currentUsage(storeId: string, unit: UsageUnit) {
    if (isPooled(unit)) {
      const { allowance, period, periodEnd, unitTotals, usedCredits } =
        await this.creditPlan(storeId);
      const used = unitTotals[unit] ?? 0;
      const creditsLeft = Math.max(0, allowance - usedCredits);
      return {
        allowance: used + Math.floor(creditsLeft / aiCreditWeights[unit]),
        period,
        periodEnd,
        used,
      };
    }
    const { allowance, periodStart, periodEnd } = await this.billing.currentAllowance(
      storeId,
      unit,
    );
    // Billing counts periods in UTC calendar days, so the UTC date names the period.
    const period = periodStart.toISOString().slice(0, 10);
    const used = await this.repository.periodTotal(storeId, unit, period);
    return { allowance, period, periodEnd, used };
  }

  private async creditPlan(storeId: string) {
    const { allowance, periodStart, periodEnd } = await this.billing.currentAllowance(
      storeId,
      aiCreditsLimit,
    );
    const period = periodStart.toISOString().slice(0, 10);
    const unitTotals = await this.repository.periodTotalsByUnit(storeId, period);
    let usedCredits = 0;
    for (const unit of creditUnits) usedCredits += (unitTotals[unit] ?? 0) * aiCreditWeights[unit];
    return { allowance, period, periodEnd, unitTotals, usedCredits };
  }

  // The 80% and 100% notices follow the plan's credits as one total, and each free reply draft unit
  // has none.
  private async notifyThresholds(
    storeId: string,
    unit: UsageUnit,
    quantity: number,
    period: string,
  ) {
    if (!isPooled(unit)) return;
    const { allowance, usedCredits } = await this.creditPlan(storeId);
    const before = usedCredits - quantity * aiCreditWeights[unit];
    for (const percent of thresholdPercents) {
      const line = allowance * percent;
      if (before * 100 < line && usedCredits * 100 >= line)
        await this.notifyThreshold(storeId, period, percent);
    }
  }

  private notifyThreshold(storeId: string, period: string, percent: number) {
    return this.notifications.notify(storeId, {
      type: 'usage.threshold_reached',
      category: 'billing',
      dedupeKey: `usage-${percent}:${aiCreditsLimit}:${period}`,
      recipientPermission: 'billing.view',
      title:
        percent === 100
          ? 'You have used all your AI credits for this plan period'
          : `You have used ${percent}% of your AI credits for this plan period`,
      body: 'Top up or change your plan to keep using them.',
    });
  }

  // Totals live on invoice lines and in daily metrics, so raw events go after 13 months.
  async purgeExpired(): Promise<void> {
    while ((await this.repository.purgeExpiredBatch(PURGE_BATCH)) === PURGE_BATCH);
  }
}
