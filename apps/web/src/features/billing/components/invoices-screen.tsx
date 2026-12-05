'use client';

import { CalendarDays, Receipt } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';

import type { PlanOverview } from '@dakly/contracts/billing';
import { formatMoney } from '@dakly/contracts/money';
import { Button } from '@dakly/ui/button';
import { Card } from '@dakly/ui/card';
import { EmptyState } from '@dakly/ui/empty-state';
import { QueryError } from '@dakly/ui/query-error';
import { Skeleton } from '@dakly/ui/skeleton';

import { useInvoices } from '../api/invoices';
import { usePlanOverview } from '../api/plan-overview';
import { cycleLabels } from '../billing-data';
import { InvoiceList } from './invoice-list';
import { PaymentMethods } from './payment-methods';
import { BanglaLine } from '@/components/bangla-line';
import { SettingsWorkspace } from '@/components/settings-workspace';
import { formatLongDate } from '@/lib/format-date';

export function InvoicesScreen({ billingInformation }: { billingInformation: ReactNode }) {
  const overview = usePlanOverview();
  const invoices = useInvoices();
  const rows = invoices.data?.pages.flatMap((page) => page.invoices);
  return (
    <SettingsWorkspace active="invoices">
      {overview.data ? <NextPayment overview={overview.data} /> : null}
      <PaymentMethods />
      {billingInformation}
      <Card className="@container/invoices space-y-4">
        <div>
          <h2 className="text-md font-semibold">Invoices</h2>
          <p className="text-sm text-text-muted">All amounts include applicable VAT.</p>
        </div>
        {invoices.isError && (
          <QueryError message="Could not load invoices." onRetry={() => void invoices.refetch()} />
        )}
        {invoices.isPending && <Skeleton className="h-20 w-full" />}
        {rows?.length === 0 && (
          <EmptyState
            icon={Receipt}
            title="No invoices yet"
            description={
              <>
                Your invoices appear here after your first payment.
                <BanglaLine>প্রথম পেমেন্টের পর আপনার ইনভয়েস এখানে দেখা যাবে।</BanglaLine>
              </>
            }
            className="py-10"
          />
        )}
        {rows && rows.length > 0 && <InvoiceList invoices={rows} />}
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
