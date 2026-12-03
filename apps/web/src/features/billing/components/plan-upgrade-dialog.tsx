import { useMutation, useQuery } from '@tanstack/react-query';

import type { PlanOverview, PublicPlan } from '@dakly/contracts/billing';
import { formatMoney } from '@dakly/contracts/money';
import type {
  StartSubscriptionPayment,
  SubscriptionPaymentCheckout,
  SubscriptionUpgradeQuote,
} from '@dakly/contracts/payments';
import { Button } from '@dakly/ui/button';
import { QueryError } from '@dakly/ui/query-error';
import { Skeleton } from '@dakly/ui/skeleton';

import { cycleLabels } from '../billing-data';
import { SessionDialog } from '@/components/session-dialog';
import { formatLongDate } from '@/lib/format-date';
import { useStoreRequest } from '@/lib/store-request';

const checkoutPath = '/billing/subscription-payment';

type PlanUpgradeDialogProps = {
  plan: PublicPlan;
  overview: PlanOverview;
  onClose: () => void;
};

export function PlanUpgradeDialog({ plan, overview, onClose }: PlanUpgradeDialogProps) {
  const { quote, checkout } = useUpgradeCheckout(plan.code);
  const price = quote.data;
  return (
    <SessionDialog
      open
      title={`Upgrade to ${plan.name}`}
      onClose={onClose}
      closeDisabled={checkout.isPending}
      className="w-[calc(100%-2rem)] p-4 sm:p-5"
    >
      <div className="space-y-4">
        {quote.isPending && <Skeleton className="h-44" aria-label="Loading upgrade price" />}
        {quote.isError && (
          <QueryError message={quote.error.message} onRetry={() => void quote.refetch()} />
        )}
        {price && !quote.isError && (
          <UpgradeSummary plan={plan} overview={overview} price={price} />
        )}
        {checkout.error && (
          <p role="alert" className="text-sm text-danger">
            {checkout.error.message}
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-2 border-t border-border pt-3">
          <Button variant="secondary" onClick={onClose} disabled={checkout.isPending}>
            Cancel
          </Button>
          {price && !quote.isError && (
            <Button
              loading={checkout.isPending}
              disabled={quote.isFetching}
              onClick={() => checkout.mutate(price.amountPoisha)}
            >
              Pay {formatMoney(price.amountPoisha)}
            </Button>
          )}
        </div>
      </div>
    </SessionDialog>
  );
}

function useUpgradeCheckout(planCode: string) {
  const { request, contextTag } = useStoreRequest();
  const quote = useQuery({
    queryKey: ['billing', contextTag, 'upgrade-quote', planCode],
    queryFn: ({ signal }) =>
      request<SubscriptionUpgradeQuote>(
        `${checkoutPath}/upgrade-quote?${new URLSearchParams({ planCode: planCode })}`,
        { signal },
      ),
    enabled: Boolean(contextTag),
    gcTime: 0,
    retry: false,
  });
  const checkout = useMutation({
    mutationFn: (maximumAmountPoisha: number) =>
      request<SubscriptionPaymentCheckout>(checkoutPath, {
        method: 'POST',
        body: {
          gateway: 'nagad',
          upgradePlanCode: planCode,
          maximumAmountPoisha,
        } satisfies StartSubscriptionPayment,
      }),
    onSuccess: ({ redirectUrl }) => window.location.assign(redirectUrl),
    onError: () => void quote.refetch(),
  });
  return { quote, checkout };
}

function UpgradeSummary({
  plan,
  overview,
  price,
}: {
  plan: PublicPlan;
  overview: PlanOverview;
  price: SubscriptionUpgradeQuote;
}) {
  return (
    <>
      <dl className="space-y-3 rounded-lg border border-border p-3 text-sm tabular-nums">
        <div className="flex justify-between gap-3">
          <dt>
            {plan.name} plan · {cycleLabels[overview.billingCycle]}
            <span className="block text-xs text-text-muted">
              Through {formatLongDate(price.periodEnd)}
            </span>
          </dt>
          <dd>{formatMoney(price.remainingPricePoisha)}</dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt>Credit for unused {overview.planName} time</dt>
          <dd className="text-success">−{formatMoney(price.unusedCreditPoisha)}</dd>
        </div>
        <div className="flex justify-between gap-3 border-t border-border pt-3">
          <dt>VAT ({overview.vatRateBasisPoints / 100}%)</dt>
          <dd>{formatMoney(price.vatPoisha)}</dd>
        </div>
        <div className="flex justify-between gap-3 font-semibold">
          <dt>Due today</dt>
          <dd>{formatMoney(price.amountPoisha)}</dd>
        </div>
      </dl>
      <div className="space-y-2">
        <p className="text-sm font-medium">Pay with</p>
        <p className="rounded-lg border border-border bg-surface-muted px-3 py-2 text-sm font-medium">
          Nagad
        </p>
      </div>
    </>
  );
}
