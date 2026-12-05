'use client';

import { formatMoney } from '@dakly/contracts/money';
import { Button } from '@dakly/ui/button';
import { Card } from '@dakly/ui/card';
import { Skeleton } from '@dakly/ui/skeleton';

import { useUnconfirmedPayments } from '../api/reconciliation';
import { gatewayNames } from './line-card';
import { formatDate } from '@/lib/format-date';

export function UnconfirmedPayments() {
  const unconfirmed = useUnconfirmedPayments();
  const payments = unconfirmed.data?.pages.flatMap((page) => page.payments);
  return (
    <section className="space-y-3" aria-labelledby="unconfirmed-payments">
      <h2 id="unconfirmed-payments" className="text-lg font-semibold">
        Payments unconfirmed after 3 days
      </h2>
      {unconfirmed.isPending ? <Skeleton className="h-20 w-full" /> : null}
      {unconfirmed.error ? <p role="alert">{unconfirmed.error.message}</p> : null}
      {payments?.length === 0 ? <p>No payments are overdue for settlement.</p> : null}
      <div className="grid gap-4 md:grid-cols-2">
        {payments?.map((payment) => (
          <Card key={payment.id} className="space-y-2 p-4">
            <h3 className="font-semibold">
              {gatewayNames[payment.gateway]} · {formatMoney(payment.amountPoisha)}
            </h3>
            <dl className="grid grid-cols-2 gap-1">
              <dt className="text-text-muted">Verified on</dt>
              <dd>{formatDate(payment.succeededAt)}</dd>
              <dt className="text-text-muted">Gateway transaction</dt>
              <dd className="break-all">{payment.gatewayTransactionId ?? 'Unavailable'}</dd>
              <dt className="text-text-muted">Dakly payment ID</dt>
              <dd className="break-all">{payment.id}</dd>
              <dt className="text-text-muted">Shop ID</dt>
              <dd className="break-all">{payment.storeId}</dd>
            </dl>
          </Card>
        ))}
      </div>
      {unconfirmed.hasNextPage ? (
        <Button
          type="button"
          variant="secondary"
          loading={unconfirmed.isFetchingNextPage}
          onClick={() => void unconfirmed.fetchNextPage()}
        >
          Show more unconfirmed payments
        </Button>
      ) : null}
    </section>
  );
}
