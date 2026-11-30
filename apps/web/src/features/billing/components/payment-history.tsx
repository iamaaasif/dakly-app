import { Download } from 'lucide-react';
import Link from 'next/link';

import type { InvoiceSummary } from '@dakly/contracts/billing';
import { formatMoney } from '@dakly/contracts/money';
import { Badge } from '@dakly/ui/badge';
import { Card } from '@dakly/ui/card';
import { QueryError } from '@dakly/ui/query-error';
import { Skeleton } from '@dakly/ui/skeleton';

import { useInvoices } from '../api/invoices';
import { formatLongDate } from '@/lib/format-date';

const statusLabels = { paid: 'Paid', open: 'Open', void: 'Void' } as const;
const previewCount = 4;

export function PaymentHistory() {
  const history = useInvoices();
  const invoices = history.data?.invoices ?? [];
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
      {!history.isError && !history.data && <Skeleton className="h-24 w-full" />}
      {history.data && invoices.length === 0 && (
        <p className="border-t border-border pt-4 text-sm text-text-muted">
          Your invoices appear here after your first payment.
        </p>
      )}
      {invoices.length > 0 && (
        <ul className="divide-y divide-border border-y border-border">
          {invoices.slice(0, previewCount).map((invoice) => (
            <InvoiceRow key={invoice.id} invoice={invoice} />
          ))}
        </ul>
      )}
      {invoices.length > previewCount && (
        <Link href="/billing/invoices" className="inline-block text-sm font-medium hover:underline">
          Show all {invoices.length}
        </Link>
      )}
    </Card>
  );
}

function InvoiceRow({ invoice }: { invoice: InvoiceSummary }) {
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3 text-sm">
      <div className="w-full min-w-0 space-y-1 sm:w-auto sm:flex-1">
        <p className="font-medium">{invoice.description}</p>
        <p className="text-xs text-text-muted">
          {formatLongDate(invoice.issuedAt)} · {invoice.number}
        </p>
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
