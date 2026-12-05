'use client';

import { useSearchParams } from 'next/navigation';

import type {
  ShopBillingResponse,
  ShopBillingSubscription,
} from '@dakly/contracts/admin-shop-billing';
import { formatMoney } from '@dakly/contracts/money';
import { Button } from '@dakly/ui/button';
import { Card } from '@dakly/ui/card';

import { useShopBilling } from '../api/shop-billing';
import { BillingChangeForm } from './billing-change-form';
import { BillingHistory } from './billing-history';
import { formatDate } from '@/lib/format-date';
import { ListSkeleton } from '@/platform/layout/staff-skeleton';

export function ShopBillingPanel({ storeId }: { storeId: string }) {
  const params = useSearchParams();
  const query = {
    invoiceCursor: params.get('invoiceCursor') ?? undefined,
    paymentCursor: params.get('paymentCursor') ?? undefined,
  };
  const billing = useShopBilling(storeId, query);
  if (billing.isPending) return <ListSkeleton label="Loading billing…" />;
  if (billing.isError)
    return (
      <div className="space-y-2">
        <p role="alert">{billing.error.message}</p>
        <Button variant="secondary" onClick={() => billing.refetch()}>
          Retry billing
        </Button>
      </div>
    );

  const { subscription, plans, canChange } = billing.data;
  return (
    <section className="space-y-4" aria-labelledby="shop-billing-heading">
      <h2 id="shop-billing-heading" className="text-lg font-semibold">
        Shop billing
      </h2>
      {subscription ? (
        <SubscriptionSummary subscription={subscription} />
      ) : (
        <p>No subscription for this shop.</p>
      )}
      {canChange && subscription ? (
        <BillingControls storeId={storeId} subscription={subscription} plans={plans} />
      ) : null}
      <BillingHistory history={billing.data} query={query} />
    </section>
  );
}

function BillingControls({
  storeId,
  subscription,
  plans,
}: {
  storeId: string;
  subscription: ShopBillingSubscription;
  plans: ShopBillingResponse['plans'];
}) {
  if (subscription.status === 'cancelled' || subscription.isCancellationScheduled) return null;
  return (
    <div className="grid items-start gap-4 md:grid-cols-2">
      {subscription.status === 'trialing' ? (
        <BillingChangeForm storeId={storeId} kind="trial" plans={plans} />
      ) : null}
      {plans.length ? <BillingChangeForm storeId={storeId} kind="plan" plans={plans} /> : null}
    </div>
  );
}
function SubscriptionSummary({ subscription }: { subscription: ShopBillingSubscription }) {
  return (
    <Card className="space-y-2 p-4">
      <h3 className="text-lg font-semibold">{subscription.planName}</h3>
      <p>
        {subscription.status.replaceAll('_', ' ')} · {formatMoney(subscription.pricePoisha)} ·{' '}
        {subscription.billingCycle}
      </p>
      <dl className="space-y-2 text-sm">
        <div>
          <dt className="font-medium">Current period</dt>
          <dd>
            {formatDate(subscription.currentPeriodStart)} to{' '}
            {formatDate(subscription.currentPeriodEnd)}
          </dd>
        </div>
        {subscription.trialEndsAt ? (
          <div>
            <dt className="font-medium">Trial ends</dt>
            <dd>{formatDate(subscription.trialEndsAt)}</dd>
          </div>
        ) : null}
        {subscription.pendingPlanName || subscription.pendingBillingCycle ? (
          <div>
            <dt className="font-medium">Next bill</dt>
            <dd>
              {subscription.pendingPlanName ?? subscription.planName} ·{' '}
              {subscription.pendingBillingCycle ?? subscription.billingCycle}
            </dd>
          </div>
        ) : null}
      </dl>
      {subscription.isCancellationScheduled ? (
        <p>Cancellation scheduled for the end of this period.</p>
      ) : null}
    </Card>
  );
}
