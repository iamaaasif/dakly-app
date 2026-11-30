import { Inject, Injectable } from '@nestjs/common';

import type { AiCredits, AiUsage, AiUsageType, UsageUnit } from '@dakly/contracts/billing';
import { aiUsageTypes } from '@dakly/contracts/billing';
import { aiCreditWeights } from '@dakly/contracts/plan-pricing';

import { AiCreditPoolService } from '../ai-credits/ai-credit-pool.service';
import { BillingService } from '../billing/billing.service';
import { NotificationsService } from '../notifications/notifications.service';
import { StoreTransaction } from '../platform/database/store-transaction';
import { usageError } from './usage.errors';
import { type UsageEvent, UsageRepository } from './usage.repository';

export type ConsumeUsageInput = { unit: UsageUnit; quantity: number; reference: string };

// Free reply drafts fall back to content credits, so running out of them needs no warning.
const unitNames: Record<Exclude<UsageUnit, 'ai_reply_draft'>, string> = {
  ai_conversation: 'AI conversations',
  ai_content: 'AI content drafts',
  ai_ask: 'Ask Dakly AI answers',
  ai_scan: 'Khata pages read',
};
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
// Units the plan allowance covers first and purchased credits cover after it. Free reply drafts
// are not in the pool, so they stop at their allowance.
type PooledUnit = keyof typeof aiCreditWeights;
function isPooled(unit: UsageUnit): unit is PooledUnit {
  return unit in aiCreditWeights;
}

// Units of a request the plan allowance cannot cover, and the credits they take from the pool.
function splitAllowance(unit: UsageUnit, used: number, allowance: number, quantity: number) {
  const overflowUnits = quantity - Math.min(quantity, Math.max(0, allowance - used));
  return { overflowUnits, credits: isPooled(unit) ? overflowUnits * aiCreditWeights[unit] : 0 };
}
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
      const { allowance, remaining } = await this.summary(storeId, key);
      credits.push({ key, used: Math.max(0, allowance - remaining), allowance });
    }
    const { period, periodEnd } = await this.currentUsage(storeId, 'ai_conversation');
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

  // The plan side counts each unit's allowance at its credit weight, so one number covers chat,
  // Ask, content and scans.
  async aiCredits(storeId: string, planResetsAt: Date): Promise<AiCredits> {
    let planAllowance = 0;
    let fromPlan = 0;
    for (const unit of creditUnits) {
      const { allowance, remaining } = await this.summary(storeId, unit);
      planAllowance += allowance * aiCreditWeights[unit];
      fromPlan += remaining * aiCreditWeights[unit];
    }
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
      await this.repository.lockUnit(storeId, unit);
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
      if (unit !== 'ai_reply_draft')
        for (const percent of thresholdPercents) {
          const line = allowance * percent;
          if (used * 100 < line && (used + quantity) * 100 >= line)
            await this.notifyThreshold(storeId, unit, period, percent);
        }
      return event;
    });
  }

  private spendPurchased(storeId: string, unit: UsageUnit, reference: string, credits: number) {
    return credits > 0 && this.pool.spend(storeId, credits, `usage:${unit}:${reference}`);
  }

  private async currentUsage(storeId: string, unit: UsageUnit) {
    const { allowance, periodStart, periodEnd } = await this.billing.currentAllowance(
      storeId,
      unit,
    );
    // Billing counts periods in UTC calendar days, so the UTC date names the period.
    const period = periodStart.toISOString().slice(0, 10);
    const used = await this.repository.periodTotal(storeId, unit, period);
    return { allowance, period, periodEnd, used };
  }

  private notifyThreshold(
    storeId: string,
    unit: keyof typeof unitNames,
    period: string,
    percent: number,
  ) {
    const name = unitNames[unit];
    return this.notifications.notify(storeId, {
      type: 'usage.threshold_reached',
      category: 'billing',
      dedupeKey: `usage-${percent}:${unit}:${period}`,
      recipientPermission: 'billing.view',
      title:
        percent === 100
          ? `You have used all your ${name} for this plan period`
          : `You have used ${percent}% of your ${name} for this plan period`,
      body: 'Top up or change your plan to keep using them.',
    });
  }

  // Totals live on invoice lines and in daily metrics, so raw events go after 13 months.
  async purgeExpired(): Promise<void> {
    while ((await this.repository.purgeExpiredBatch(PURGE_BATCH)) === PURGE_BATCH);
  }
}
