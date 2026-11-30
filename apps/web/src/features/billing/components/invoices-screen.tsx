'use client';

import { CalendarDays, Download } from 'lucide-react';
import Link from 'next/link';

import type { InvoiceSummary } from '@dakly/contracts/billing';
import { formatMoney } from '@dakly/contracts/money';
import { Badge } from '@dakly/ui/badge';
import { Card } from '@dakly/ui/card';
import { PageHeader } from '@dakly/ui/page-header';
import { QueryError } from '@dakly/ui/query-error';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@dakly/ui/table';

import { useInvoices } from '../api/invoices';
import { usePlanOverview } from '../api/plan-overview';
import { cycleLabels, type BillingOverview } from '../billing-data';
import { PaymentMethods } from './payment-methods';
import { formatLongDate } from '@/lib/format-date';

const statusLabels = { paid: 'Paid', open: 'Open', void: 'Void' } as const;

export function InvoicesScreen() {
  const overview = usePlanOverview();
  const invoices = useInvoices();
  return (
    <main className="space-y-6 p-4 md:p-8">
      <PageHeader
        title="Payments and invoices"
        description="How you pay Dakly and your invoices."
      />
      {overview.data ? <NextPayment overview={overview.data} /> : null}
      {overview.data ? <PaymentMethods renewalMethod={overview.data.renewalMethod} /> : null}
      <Card className="space-y-4">
        <h2 className="text-lg font-semibold">Invoices</h2>
        {invoices.isError && (
          <QueryError message="Could not load invoices." onRetry={() => void invoices.refetch()} />
        )}
        {invoices.data?.invoices.length === 0 && (
          <p className="text-sm text-text-muted">
            Your invoices appear here after your first payment.
          </p>
        )}
        {invoices.data && invoices.data.invoices.length > 0 && (
          <InvoiceTable invoices={invoices.data.invoices} />
        )}
      </Card>
    </main>
  );
}

function NextPayment({ overview }: { overview: BillingOverview }) {
  const cycle = cycleLabels[overview.billingCycle].toLowerCase();
  return (
    <Card className="flex flex-wrap items-center justify-between gap-4">
      <div className="flex items-center gap-4">
        <span className="bg-action-soft rounded-md p-3 text-action">
          <CalendarDays size={20} aria-hidden="true" />
        </span>
        <div>
          <p className="font-semibold">
            Next payment: {formatMoney(overview.nextBillPoisha)} on{' '}
            {formatLongDate(overview.periodEnd)}
          </p>
          <p className="text-sm text-text-muted">
            {overview.planName} plan, {cycle}
          </p>
        </div>
      </div>
      <Link
        href="/billing"
        className="rounded-md border border-input-border px-4 py-2 text-sm font-medium hover:bg-surface-muted"
      >
        View plan
      </Link>
    </Card>
  );
}

function InvoiceTable({ invoices }: { invoices: InvoiceSummary[] }) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Invoice</TableHead>
          <TableHead>Date</TableHead>
          <TableHead>Item</TableHead>
          <TableHead className="text-right">Amount</TableHead>
          <TableHead className="text-right">VAT</TableHead>
          <TableHead>Status</TableHead>
          <TableHead>
            <span className="sr-only">PDF</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {invoices.map((invoice) => (
          <TableRow key={invoice.id}>
            <TableCell className="font-medium">{invoice.number}</TableCell>
            <TableCell>{formatLongDate(invoice.issuedAt)}</TableCell>
            <TableCell>{invoice.description}</TableCell>
            <TableCell className="text-right">{formatMoney(invoice.totalPoisha)}</TableCell>
            <TableCell className="text-right">{formatMoney(invoice.vatPoisha)}</TableCell>
            <TableCell>
              <Badge variant={invoice.status === 'paid' ? 'success' : 'neutral'}>
                {statusLabels[invoice.status]}
              </Badge>
            </TableCell>
            <TableCell>
              <a
                href={`/billing/invoices/${invoice.id}/print#print`}
                target="_blank"
                rel="noreferrer"
                aria-label={`Download invoice ${invoice.number}`}
                className="inline-flex items-center gap-1 text-action hover:underline"
              >
                <Download size={16} aria-hidden="true" />
                PDF
              </a>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
