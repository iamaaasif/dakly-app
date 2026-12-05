import type { PlanOverview, PublicPlan } from '@dakly/contracts/billing';
import { formatCount } from '@dakly/contracts/money';
import { Button } from '@dakly/ui/button';

import { SessionDialog } from '@/components/session-dialog';
import { formatLongDate } from '@/lib/format-date';

type PlanDowngradeDialogProps = {
  plan: PublicPlan;
  overview: PlanOverview;
  pending: boolean;
  error?: string;
  onClose: () => void;
  onConfirm: () => void;
};

export function PlanDowngradeDialog({
  plan,
  overview,
  pending,
  error,
  onClose,
  onConfirm,
}: PlanDowngradeDialogProps) {
  const endDate = formatLongDate(overview.periodEnd);
  const { seats, ai_credits: aiCredits } = plan.limits;
  return (
    <SessionDialog
      open
      title={`Downgrade to ${plan.name}?`}
      closeDisabled={pending}
      onClose={onClose}
      className="w-[calc(100%-2rem)] p-4 sm:p-5"
    >
      <div className="space-y-3 text-sm">
        <p>
          You keep {overview.planName} until your plan renews on {endDate}. Your shop keeps its
          existing customers and team members.
        </p>
        {overview.isCancellationScheduled && (
          <p className="text-warning">
            Your plan is set to end on {endDate}. Keep your plan in Billing for the downgrade to
            apply at renewal.
          </p>
        )}
        <p>
          {seats === undefined
            ? 'New invitations need an open team seat on the new plan.'
            : `${plan.name} includes ${formatCount(seats)} team ${seats === 1 ? 'seat' : 'seats'}. If the team fills those seats, free a seat before inviting someone.`}
        </p>
        {aiCredits !== undefined && (
          <p>
            {plan.name} includes {formatCount(aiCredits)} AI credits per month. You can still use
            available purchased AI credits.
          </p>
        )}
        {error && (
          <p role="alert" className="text-danger">
            {error}
          </p>
        )}
      </div>
      <div className="mt-4 flex flex-wrap justify-end gap-2 border-t border-border pt-3">
        <Button variant="secondary" onClick={onClose} disabled={pending}>
          Cancel
        </Button>
        <Button loading={pending} onClick={onConfirm}>
          Schedule downgrade
        </Button>
      </div>
    </SessionDialog>
  );
}
