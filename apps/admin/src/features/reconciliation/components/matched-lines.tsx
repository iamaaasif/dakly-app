'use client';

import { useState } from 'react';

import { Button } from '@dakly/ui/button';
import { Skeleton } from '@dakly/ui/skeleton';

import { useMatchedLines } from '../api/reconciliation';
import { LineCard } from './line-card';
import { useSettlementRefundPayment } from '@/features/refunds/api/refunds';
import { RefundPaymentCard } from '@/features/refunds/components/refunds-panel';

function LineRefund({ lineId }: { lineId: string }) {
  const payment = useSettlementRefundPayment(lineId);
  const details = payment.data?.payments[0];
  if (payment.error) return <p role="alert">{payment.error.message}</p>;
  if (payment.isPending) return <Skeleton className="h-20 w-full" />;
  if (!details) return <p>This payment is unavailable for refund.</p>;
  return <RefundPaymentCard target={{ lineId }} payment={details} />;
}

export function MatchedLines() {
  const matched = useMatchedLines();
  const [refundLine, setRefundLine] = useState<string>();
  const lines = matched.data?.pages.flatMap((page) => page.lines);
  return (
    <section className="space-y-3" aria-labelledby="matched-lines">
      <h2 id="matched-lines" className="text-lg font-semibold">
        Matched settlement lines
      </h2>
      {matched.isPending ? <Skeleton className="h-20 w-full" /> : null}
      {matched.error ? <p role="alert">{matched.error.message}</p> : null}
      {lines?.length === 0 ? <p>No settlement lines have matched.</p> : null}
      <div className="grid items-start gap-4 md:grid-cols-2">
        {lines?.map((line) => (
          <LineCard key={line.id} line={line}>
            <Button
              type="button"
              variant="secondary"
              aria-expanded={refundLine === line.id}
              onClick={() => setRefundLine(refundLine === line.id ? undefined : line.id)}
            >
              Refund payment
            </Button>
            {refundLine === line.id ? <LineRefund lineId={line.id} /> : null}
          </LineCard>
        ))}
      </div>
      {matched.hasNextPage ? (
        <Button
          type="button"
          variant="secondary"
          loading={matched.isFetchingNextPage}
          onClick={() => void matched.fetchNextPage()}
        >
          Show more matched lines
        </Button>
      ) : null}
    </section>
  );
}
