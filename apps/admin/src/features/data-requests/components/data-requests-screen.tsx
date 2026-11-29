'use client';
import Link from 'next/link';

import { Skeleton } from '@dakly/ui/skeleton';

import { useDataRequests } from '../api/data-requests';
import { RequestCard } from './request-card';

const filters = [
  { status: undefined, label: 'Open and in progress' },
  { status: 'done', label: 'Done' },
  { status: 'rejected', label: 'Rejected' },
] as const;

type Props = { staffId: string; role: string; status: 'done' | 'rejected' | undefined };

export function DataRequestsScreen({ staffId, role, status }: Props) {
  const requests = useDataRequests(status);
  return (
    <main className="mx-auto max-w-5xl space-y-6 p-4">
      <Link href="/" className="text-action underline">
        Staff home
      </Link>
      <h1 className="text-xl font-semibold">Data requests</h1>
      <p className="text-muted">
        Shops ask to export their data, delete their store, or delete a customer. Claim a request,
        check who asked, then complete or reject it. Each step needs a reason and is written to the
        staff audit log first.
      </p>
      <nav aria-label="Request status" className="flex flex-wrap gap-4">
        {filters.map((filter) => (
          <Link
            key={filter.label}
            href={filter.status ? `/data-requests?status=${filter.status}` : '/data-requests'}
            aria-current={filter.status === status ? 'page' : undefined}
            className={
              filter.status === status ? 'font-semibold underline' : 'text-action underline'
            }
          >
            {filter.label}
          </Link>
        ))}
      </nav>
      {requests.isPending ? <Skeleton className="h-40 w-full" /> : null}
      {requests.error ? <p role="alert">{requests.error.message}</p> : null}
      {requests.data?.requests.length === 0 ? <p>No requests here.</p> : null}
      <div className="grid gap-4 md:grid-cols-2">
        {requests.data?.requests.map((request) => (
          <RequestCard key={request.id} request={request} staffId={staffId} role={role} />
        ))}
      </div>
    </main>
  );
}
