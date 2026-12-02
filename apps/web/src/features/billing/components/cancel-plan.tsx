import { useState } from 'react';

import type { PlanOverview } from '@dakly/contracts/billing';
import { Button } from '@dakly/ui/button';

import { useSubscriptionAction } from '../api/subscription-actions';
import { SessionDialog } from '@/components/session-dialog';
import { formatLongDate } from '@/lib/format-date';

export function CancelPlan({ overview }: { overview: PlanOverview }) {
  const [confirming, setConfirming] = useState(false);
  const cancel = useSubscriptionAction({ path: '/billing/cancel' });
  const resume = useSubscriptionAction({ path: '/billing/resume' });
  const endDate = formatLongDate(overview.periodEnd);

  if (overview.isCancellationScheduled)
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-md bg-warning-soft p-4 text-warning">
        <p>Your plan ends on {endDate}. You keep everything until then.</p>
        <Button
          variant="secondary"
          loading={resume.isPending}
          onClick={() => resume.mutate(undefined)}
        >
          Keep my plan
        </Button>
      </div>
    );

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 px-1">
      <p className="text-sm text-text-muted">You keep your plan until {endDate} if you cancel.</p>
      <Button variant="link" className="text-danger" onClick={() => setConfirming(true)}>
        Cancel plan
      </Button>
      {confirming ? (
        <SessionDialog open title="Cancel your plan?" onClose={() => setConfirming(false)}>
          <p className="mb-4">
            Your plan stays active until {endDate}. After that your shop becomes read-only. You can
            change your mind before then.
          </p>
          {cancel.error ? <p role="alert">{cancel.error.message}</p> : null}
          <Button
            variant="danger"
            loading={cancel.isPending}
            onClick={() => cancel.mutate(undefined, { onSuccess: () => setConfirming(false) })}
          >
            Cancel plan
          </Button>
        </SessionDialog>
      ) : null}
    </div>
  );
}
