'use client';
import Link from 'next/link';

import type { StaffIdentity } from '@dakly/contracts/staff-auth';
import { Skeleton } from '@dakly/ui/skeleton';

import { useReconciliationQueue } from '../api/reconciliation';
import { LineCard } from './line-card';
import { MatchedLines } from './matched-lines';
import { StalledRefunds } from './stalled-refunds';
import { UnconfirmedPayments } from './unconfirmed-payments';

const editRoles: StaffIdentity['role'][] = ['super_admin', 'finance'];

export function ReconciliationScreen({ role }: { role: StaffIdentity['role'] }) {
  const canEdit = editRoles.includes(role);
  const queue = useReconciliationQueue();
  return (
    <main className="mx-auto max-w-5xl space-y-6 p-4">
      <Link href="/" className="text-action underline">
        Staff home
      </Link>
      <h1 className="text-xl font-semibold">Reconciliation queue</h1>
      <section className="space-y-3" aria-labelledby="open-lines">
        <h2 id="open-lines" className="text-lg font-semibold">
          Open settlement lines
        </h2>
        <p className="text-muted">
          Match an open line by hand, mark it as a gateway error, or escalate it for review. Each
          action records the reason in the staff audit log.
        </p>
        {queue.isPending ? <Skeleton className="h-40 w-full" /> : null}
        {queue.error ? <p role="alert">{queue.error.message}</p> : null}
        {queue.data?.lines.length === 0 ? <p>No open settlement lines.</p> : null}
        <div className="grid items-start gap-4 md:grid-cols-2">
          {queue.data?.lines.map((line) => (
            <LineCard key={line.id} line={line} canEdit={canEdit} />
          ))}
        </div>
      </section>
      <UnconfirmedPayments />
      {canEdit ? <MatchedLines /> : null}
      {canEdit ? <StalledRefunds /> : null}
    </main>
  );
}
