import type { PlanOverview, PublicPlan } from '@dakly/contracts/billing';
import { formatCount } from '@dakly/contracts/money';
import { Button } from '@dakly/ui/button';

import { cycleLabels, planPriceForCycle } from '../billing-data';
import { SessionDialog } from '@/components/session-dialog';
import { formatLongDate } from '@/lib/format-date';

type PlanDowngradeDialogProps = {
  plan: PublicPlan;
  overview: PlanOverview;
  cycle: PlanOverview['billingCycle'];
  pending: boolean;
  error?: string;
  onClose: () => void;
  onConfirm: () => void;
};

export function PlanDowngradeDialog({
  plan,
  overview,
  cycle,
  pending,
  error,
  onClose,
  onConfirm,
}: PlanDowngradeDialogProps) {
  const endDate = formatLongDate(overview.periodEnd);
  const overdue = overview.status === 'past_due';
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
          {overdue
            ? `Your last period ended on ${endDate}. The renewal is past due.`
            : `Your current period ends on ${endDate}.`}
        </p>
        <NextBillingPeriod plan={plan} cycle={cycle} overdue={overdue} />
        <p>Your shop keeps its existing customers and team members.</p>
        {overview.isCancellationScheduled && (
          <p className="text-warning">
            Your plan is set to end on {endDate}. Keep your plan in Billing for the downgrade to
            apply at renewal.
          </p>
        )}
        <PlanLimits plan={plan} />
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

function PlanLimits({ plan }: { plan: PublicPlan }) {
  const { seats, ai_credits: aiCredits } = plan.limits;
  return (
    <>
      <p>
        {seats === undefined
          ? 'New invitations need an open team seat on the new plan.'
          : `${plan.name} includes ${formatCount(seats)} team ${seats === 1 ? 'seat' : 'seats'}. If the team fills those seats, free a seat before inviting someone.`}
      </p>
      {aiCredits !== undefined && (
        <p>
          {plan.name} includes {formatCount(aiCredits)} AI credits per billing period. You can still
          use available purchased AI credits.
        </p>
      )}
    </>
  );
}

function NextBillingPeriod({
  plan,
  cycle,
  overdue,
}: {
  plan: PublicPlan;
  cycle: PlanOverview['billingCycle'];
  overdue: boolean;
}) {
  const duration = cycleLabels[cycle].toLowerCase();
  if (planPriceForCycle(plan, cycle) > 0)
    return <p>The new {duration} period starts after Dakly verifies the renewal payment.</p>;
  if (overdue)
    return (
      <p>
        Scheduling {plan.name} on a {duration} cycle does not resolve the overdue renewal. Check
        Billing for the renewal status.
      </p>
    );
  return <p>No renewal payment is needed. The new {duration} period starts at renewal.</p>;
}
