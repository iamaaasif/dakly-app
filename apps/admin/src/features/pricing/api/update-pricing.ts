import { useMutation, useQueryClient } from '@tanstack/react-query';

import type { AdminPlan, UpdatePlanAiCreditsInput } from '@dakly/contracts/admin-plans';
import type { UpdateAiCreditPackPriceInput } from '@dakly/contracts/admin-pricing';
import type { AiCreditPack } from '@dakly/contracts/ai-credits';

import { pricingKey } from './pricing';
import { planKeys } from '@/features/plans/api/plans';
import { adminPut } from '@/lib/api-client';

type PricingChange =
  | { kind: 'pack'; id: string; values: UpdateAiCreditPackPriceInput }
  | { kind: 'plan'; id: string; values: UpdatePlanAiCreditsInput };

export function useUpdatePricing() {
  const client = useQueryClient();
  return useMutation({
    async mutationFn(change: PricingChange): Promise<AdminPlan | AiCreditPack> {
      const id = encodeURIComponent(change.id);
      return change.kind === 'pack'
        ? adminPut<AiCreditPack>(`pricing/packs/${id}`, change.values)
        : adminPut<AdminPlan>(`plans/${id}/ai-credits`, change.values);
    },
    async onSuccess(_saved, change) {
      await Promise.all([
        client.invalidateQueries({ queryKey: pricingKey }),
        change.kind === 'plan' && client.invalidateQueries({ queryKey: planKeys.all }),
      ]);
    },
  });
}
