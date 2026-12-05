import { Download, Receipt } from 'lucide-react';
import Link from 'next/link';

import type { InvoiceSummary } from '@dakly/contracts/billing';
import { formatMoney } from '@dakly/contracts/money';
import { Badge } from '@dakly/ui/badge';
import { Button } from '@dakly/ui/button';
import { Card } from '@dakly/ui/card';
import { EmptyState } from '@dakly/ui/empty-state';
import { QueryError } from '@dakly/ui/query-error';
import { Skeleton } from '@dakly/ui/skeleton';

import { useInvoices } from '../api/invoices';
import { BanglaLine } from '@/components/bangla-line';
import { formatLongDate, formatShortDate } from '@/lib/format-date';

const statusLabels = { paid: 'Paid', open: 'Open', void: 'Void' } as const;
const methods = { bkash: 'bKash', nagad: 'Nagad', bangla_qr: 'Bangla QR' } as const;
const kinds = {
  subscription: 'Subscription',
  ai_top_up: 'AI top-up',
  sms_pack: 'SMS pack',
} as const;

export function PaymentHistory() {
  const history = useInvoices(4);
  const invoices = history.data?.pages.flatMap((page) => page.invoices) ?? [];
  return (
    <Card className="space-y-3 p-5 shadow-none">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-base font-semibold">Payment history</h2>
        <Link href="/billing/invoices" className="text-sm text-text-muted hover:underline">
          Payments and invoices
        </Link>
      </div>
      {history.isError && (
        <QueryError
          message="Could not load payment history."
          onRetry={() => void history.refetch()}
        />
      )}
      {history.isPending && <Skeleton className="h-24 w-full" />}
      {history.isSuccess && !invoices.length && (
        <EmptyState
          icon={Receipt}
          title="No payments yet"
          description={
            <>
              Your invoices appear here after your first payment.
              <BanglaLine>প্রথম পেমেন্টের পর আপনার ইনভয়েস এখানে দেখা যাবে।</BanglaLine>
            </>
          }
          className="border-t border-border py-8"
        />
      )}
      {invoices.length > 0 && (
        <ul className="divide-y divide-border border-y border-border">
          {invoices.map((invoice) => (
            <InvoiceRow key={invoice.id} invoice={invoice} />
          ))}
        </ul>
      )}
      {history.hasNextPage && (
        <Button
          variant="link"
          size="sm"
          loading={history.isFetchingNextPage}
          onClick={() => void history.fetchNextPage()}
        >
          {invoices.length <= 4 ? 'Show all' : 'Show more'}
        </Button>
      )}
    </Card>
  );
}

function InvoiceRow({ invoice }: { invoice: InvoiceSummary }) {
  const period = invoicePeriod(invoice);
  const details = [formatLongDate(invoice.issuedAt), ...invoicePaymentDetails(invoice)];
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3 text-sm">
      <div className="w-full min-w-0 space-y-1 sm:w-auto sm:flex-1">
        <p className="font-medium">
          {invoice.description}
          {period && ` · ${period}`}
        </p>
        <p className="text-xs text-text-muted">{details.join(' · ')}</p>
      </div>
      <span className="ms-auto font-semibold whitespace-nowrap tabular-nums">
        {formatMoney(invoice.totalPoisha)}
      </span>
      <span className="min-w-14 text-center">
        <Badge variant={invoice.status === 'paid' ? 'success' : 'neutral'}>
          {statusLabels[invoice.status]}
        </Badge>
      </span>
      <a
        href={`/billing/invoices/${invoice.id}/print#print`}
        target="_blank"
        rel="noreferrer"
        aria-label={`Download invoice ${invoice.number}`}
        className="grid size-9 place-items-center rounded-md text-text-muted hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-focus"
      >
        <Download size={16} aria-hidden="true" />
      </a>
    </li>
  );
}

export function invoicePeriod(invoice: InvoiceSummary) {
  if (invoice.periodStart && invoice.periodEnd)
    return `${formatShortDate(invoice.periodStart)} – ${formatLongDate(invoice.periodEnd)}`;
  return null;
}

export function invoicePaymentDetails(invoice: InvoiceSummary) {
  return [
    invoice.paymentMethod && methods[invoice.paymentMethod],
    invoice.paymentReference,
    invoice.purchaseKind && kinds[invoice.purchaseKind],
  ].filter(Boolean);
}
