import { Injectable } from '@nestjs/common';

import type { AdminPricing } from '@dakly/contracts/admin-pricing';
import {
  aiCreditsLimit,
  aiCreditWeights,
  billingCycleNames,
  cycleDiscountPercent,
  cyclePricePoisha,
  monthsPerBillingCycle,
  planCatalogue,
} from '@dakly/contracts/plan-pricing';
import { aiTopUpPricing } from '@dakly/contracts/pricing';

// The one place the pricing page reads from. When pricing moves to the database, only this method
// changes.
@Injectable()
export class AdminPricingService {
  read(): AdminPricing {
    return {
      source: 'config_file',
      plans: planCatalogue.map((plan) => ({
        code: plan.code,
        name: plan.name,
        trialDays: plan.trialDays,
        monthlyPricePoisha: plan.monthlyPricePoisha,
        quarterlyPricePoisha: cyclePricePoisha(plan.monthlyPricePoisha, 'quarterly'),
        yearlyPricePoisha: cyclePricePoisha(plan.monthlyPricePoisha, 'yearly'),
        aiCredits: plan.limits[aiCreditsLimit],
        limits: { ...plan.limits },
      })),
      cycles: billingCycleNames.map((cycle) => ({
        cycle,
        months: monthsPerBillingCycle[cycle],
        discountPercent: cycleDiscountPercent[cycle],
      })),
      creditWeights: Object.entries(aiCreditWeights).map(([unit, credits]) => ({ unit, credits })),
      aiTopUp: {
        packs: aiTopUpPricing.packs.map((pack) => ({ ...pack })),
        custom: { ...aiTopUpPricing.custom },
        vatRateBasisPoints: aiTopUpPricing.vatRateBasisPoints,
        quoteValidMinutes: aiTopUpPricing.quoteValidMinutes,
        enabledGateways: [...aiTopUpPricing.enabledGateways],
      },
    };
  }
}
