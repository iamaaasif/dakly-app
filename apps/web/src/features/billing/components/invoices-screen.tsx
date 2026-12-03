'use client';

import { CalendarDays, Download } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';

import type { InvoiceSummary, PlanOverview } from '@dakly/contracts/billing';
import { formatMoney } from '@dakly/contracts/money';
import { Badge } from '@dakly/ui/badge';
import { Button } from '@dakly/ui/button';
import { Card } from '@dakly/ui/card';
import { QueryError } from '@dakly/ui/query-error';
import { Skeleton } from '@dakly/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@dakly/ui/table';

import { useInvoices } from '../api/invoices';
import { usePlanOverview } from '../api/plan-overview';
import { cycleLabels } from '../billing-data';
import { invoicePaymentDetails, invoicePeriod } from './payment-history';
import { PaymentMethods } from './payment-methods';
import { SettingsWorkspace } from '@/components/settings-workspace';
import { formatLongDate } from '@/lib/format-date';

const statusLabels = { paid: 'Paid', open: 'Open', void: 'Void' } as const;

export function InvoicesScreen({ billingInformation }: { billingInformation: ReactNode }) {
  const overview = usePlanOverview();
  const invoices = useInvoices();
  const rows = invoices.data?.pages.flatMap((page) => page.invoices);
  return (
    <SettingsWorkspace active="invoices">
      {overview.data ? <NextPayment overview={overview.data} /> : null}
      <PaymentMethods />
      {billingInformation}
      <Card className="space-y-4">
        <div>
          <h2 className="text-md font-semibold">Invoices</h2>
          <p className="text-sm text-text-muted">All amounts include applicable VAT.</p>
        </div>
        {invoices.isError && (
          <QueryError message="Could not load invoices." onRetry={() => void invoices.refetch()} />
        )}
        {invoices.isPending && <Skeleton className="h-20 w-full" />}
        {rows?.length === 0 && (
          <p className="text-sm text-text-muted">
            Your invoices appear here after your first payment.
          </p>
        )}
        {rows && rows.length > 0 && <InvoiceTable invoices={rows} />}
        {invoices.hasNextPage && (
          <Button
            variant="secondary"
            loading={invoices.isFetchingNextPage}
            onClick={() => void invoices.fetchNextPage()}
          >
            Show more
          </Button>
        )}
      </Card>
    </SettingsWorkspace>
  );
}

function NextPayment({ overview }: { overview: PlanOverview }) {
  const cycle = cycleLabels[overview.billingCycle].toLowerCase();
  const hasScheduledChange = overview.pendingPlanName || overview.pendingBillingCycle;
  return (
    <Card className="flex flex-wrap items-center justify-between gap-4">
      <div className="flex items-center gap-4">
        <span className="rounded-md bg-primary-soft p-3 text-action">
          <CalendarDays size={20} aria-hidden="true" />
        </span>
        <div>
          <p className="font-semibold">
            {hasScheduledChange
              ? `Next renewal: ${formatLongDate(overview.periodEnd)}`
              : `Next payment: ${formatMoney(overview.nextBillPoisha)} on ${formatLongDate(overview.periodEnd)}`}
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
  const hasVat = invoices.some(({ vatPoisha }) => vatPoisha > 0);
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Invoice</TableHead>
          <TableHead>Date</TableHead>
          <TableHead>Item</TableHead>
          <TableHead className="text-right">Amount</TableHead>
          {hasVat && <TableHead className="text-right">VAT</TableHead>}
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
            <TableCell>
              <p>{invoice.description}</p>
              <p className="text-xs text-text-muted">
                {[invoicePeriod(invoice), ...invoicePaymentDetails(invoice)]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            </TableCell>
            <TableCell className="text-right">{formatMoney(invoice.totalPoisha)}</TableCell>
            {hasVat && (
              <TableCell className="text-right">
                {invoice.vatPoisha > 0 ? formatMoney(invoice.vatPoisha) : '—'}
              </TableCell>
            )}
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
