'use client';
import Link from 'next/link';

import type { AssignedAdminRequest } from '@dakly/contracts/admin-home';
import { Button } from '@dakly/ui/button';
import { Card } from '@dakly/ui/card';
import { Skeleton } from '@dakly/ui/skeleton';

import { useAdminHome } from '../api/home';
import { HomeMetrics } from './home-metrics';
import { HomeProviderHealth } from './home-provider-health';
import { formatDate } from '@/lib/format-date';

const requestLabels: Record<AssignedAdminRequest['kind'], string> = {
  store_export: 'Export shop data',
  store_delete: 'Delete a shop',
  contact_delete: 'Delete a customer',
};

export function HomeDashboard({ staffId }: { staffId: string }) {
  const home = useAdminHome(staffId);
  if (home.isPending)
    return (
      <div role="status" aria-label="Loading staff dashboard">
        <Skeleton className="h-32 w-full" />
      </div>
    );
  if (home.isError)
    return (
      <Card className="space-y-3 p-4">
        <p role="alert">Dashboard metrics could not be loaded.</p>
        <Button variant="secondary" onClick={() => home.refetch()}>
          Retry dashboard
        </Button>
      </Card>
    );

  const { providerHealth, assignedRequests } = home.data;
  return (
    <>
      <HomeMetrics home={home.data} />
      <div className="grid items-start gap-3 lg:grid-cols-2">
        {providerHealth ? <HomeProviderHealth providers={providerHealth} /> : null}
        {assignedRequests ? <AssignedRequests requests={assignedRequests} /> : null}
      </div>
    </>
  );
}

function AssignedRequests({ requests }: { requests: AssignedAdminRequest[] }) {
  return (
    <Card className="p-4">
      <section aria-labelledby="assigned-requests" className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2 id="assigned-requests" className="text-lg font-semibold">
            Needs action
          </h2>
          <Link href="/data-requests" className="text-sm text-action underline">
            Data requests
          </Link>
        </div>
        {requests.length === 0 ? (
          <p className="text-sm text-text-muted">No open data requests assigned to you.</p>
        ) : (
          <ul className="divide-y divide-border">
            {requests.map((request) => (
              <li key={request.id} className="space-y-1 py-2">
                <p className="font-medium">{requestLabels[request.kind]}</p>
                <p className="text-sm text-text-muted">
                  Due <time dateTime={request.dueAt}>{formatDate(request.dueAt)}</time>
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </Card>
  );
}
