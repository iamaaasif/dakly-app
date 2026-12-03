'use client';

import { useState } from 'react';

import { Button } from '@dakly/ui/button';
import { Skeleton } from '@dakly/ui/skeleton';

import { useMatchedLines } from '@/features/reconciliation/api/reconciliation';
import { LineCard } from '@/features/reconciliation/components/line-card';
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

function RefundDisclosure({ lineId }: { lineId: string }) {
  const [opened, setOpened] = useState(false);
  return (
    <details
      className="space-y-3"
      onToggle={(event) => {
        if (event.currentTarget.open) setOpened(true);
      }}
    >
      <summary className="cursor-pointer font-medium text-action">Refund payment</summary>
      {opened ? <LineRefund lineId={lineId} /> : null}
    </details>
  );
}

export function MatchedLines() {
  const matched = useMatchedLines();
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
            <RefundDisclosure lineId={line.id} />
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
