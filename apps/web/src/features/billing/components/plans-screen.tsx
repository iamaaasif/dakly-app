'use client';

import { QueryError } from '@dakly/ui/query-error';
import { Skeleton } from '@dakly/ui/skeleton';

import { usePlanCatalogue, usePlanOverview } from '../api/plan-overview';
import { BillingLayout } from './billing-layout';
import { PlanGrid } from './plan-grid';

export function PlansScreen() {
  const overview = usePlanOverview();
  const catalogue = usePlanCatalogue();
  const failed = overview.isError || catalogue.isError;
  return (
    <BillingLayout active="Plans">
      {failed && (
        <QueryError
          message="Could not load plans."
          onRetry={() => {
            if (overview.isError) void overview.refetch();
            if (catalogue.isError) void catalogue.refetch();
          }}
        />
      )}
      {!failed && (!overview.data || !catalogue.data) && <Skeleton className="h-64 w-full" />}
      {overview.data && catalogue.data && (
        <PlanGrid plans={catalogue.data.plans} overview={overview.data} />
      )}
    </BillingLayout>
  );
}
