'use client';
import Link from 'next/link';

import { formatMoney } from '@dakly/contracts/money';
import { Card } from '@dakly/ui/card';
import { Skeleton } from '@dakly/ui/skeleton';

import { useStalledRefunds } from '../api/reconciliation';
import { formatDate } from '@/lib/format-date';

export function StalledRefunds() {
  const stalled = useStalledRefunds();
  return (
    <section className="space-y-3">
      <h2 className="text-lg font-semibold">Refunds with no answer</h2>
      <p className="text-text-muted">
        Refunds the gateway never answered, at least ten minutes after they were sent. Open the
        shop, check the gateway panel, and mark each one refunded or not refunded.
      </p>
      {stalled.isPending ? <Skeleton className="h-20 w-full" /> : null}
      {stalled.error ? <p role="alert">{stalled.error.message}</p> : null}
      {stalled.data?.refunds.length === 0 ? <p>No refunds are waiting.</p> : null}
      <div className="grid gap-3 md:grid-cols-2">
        {stalled.data?.refunds.map((refund) => (
          <Card key={refund.refundId} className="flex items-center justify-between gap-3 p-4">
            <div>
              <p className="font-semibold">{formatMoney(refund.amountPoisha)}</p>
              <p className="text-text-muted">Sent {formatDate(refund.createdAt)}</p>
            </div>
            <Link href={`/shops/${refund.storeId}?tab=refunds`} className="text-action underline">
              Open shop
            </Link>
          </Card>
        ))}
      </div>
    </section>
  );
}
