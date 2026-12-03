import { Inject, Injectable } from '@nestjs/common';

import type { AdminPricing } from '@dakly/contracts/admin-pricing';
import {
  aiCreditsLimit,
  aiCreditWeights,
  billingCycleNames,
  cycleDiscountPercent,
  cyclePricePoisha,
  monthsPerBillingCycle,
} from '@dakly/contracts/plan-pricing';
import { aiTopUpPricing } from '@dakly/contracts/pricing';

import { AiCreditsService } from '../ai-credits/ai-credits.service';
import { BillingService } from '../billing/billing.service';

@Injectable()
export class AdminPricingService {
  constructor(
    @Inject(BillingService) private readonly billing: BillingService,
    @Inject(AiCreditsService) private readonly credits: AiCreditsService,
  ) {}

  async read(): Promise<AdminPricing> {
    const [catalogue, topUp] = await Promise.all([
      this.billing.catalogue(),
      this.credits.listPacks(),
    ]);
    return {
      plans: catalogue
        .filter((plan) => plan.kind === 'plan')
        .map((plan) => ({
          code: plan.code,
          name: plan.name,
          trialDays: plan.trialDays,
          monthlyPricePoisha: plan.monthlyPricePoisha,
          quarterlyPricePoisha: cyclePricePoisha(plan.monthlyPricePoisha, 'quarterly'),
          yearlyPricePoisha: cyclePricePoisha(plan.monthlyPricePoisha, 'yearly'),
          aiCredits: plan.limits[aiCreditsLimit] ?? 0,
          limits: plan.limits,
          retiredAt: plan.retiredAt,
        })),
      cycles: billingCycleNames.map((cycle) => ({
        cycle,
        months: monthsPerBillingCycle[cycle],
        discountPercent: cycleDiscountPercent[cycle],
      })),
      creditWeights: Object.entries(aiCreditWeights).map(([unit, credits]) => ({ unit, credits })),
      aiTopUp: {
        packs: topUp.packs,
        custom: { ...aiTopUpPricing.custom },
        vatRateBasisPoints: aiTopUpPricing.vatRateBasisPoints,
        quoteValidMinutes: aiTopUpPricing.quoteValidMinutes,
        enabledGateways: [...aiTopUpPricing.enabledGateways],
      },
    };
  }
}
