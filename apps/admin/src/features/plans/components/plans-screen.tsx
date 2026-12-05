'use client';
import { useState } from 'react';

import type { StaffIdentity } from '@dakly/contracts/staff-auth';
import { Button } from '@dakly/ui/button';
import { Card } from '@dakly/ui/card';
import { QueryError } from '@dakly/ui/query-error';
import { Skeleton } from '@dakly/ui/skeleton';

import { usePlans } from '../api/plans';
import { NewPlanForm } from './new-plan-form';
import { PlanCard } from './plan-card';
import { StaffPage } from '@/platform/layout/staff-page';

const editRoles: StaffIdentity['role'][] = ['super_admin', 'finance'];

export function PlansScreen({ role }: { role: StaffIdentity['role'] }) {
  const plans = usePlans();
  const [creating, setCreating] = useState(false);
  const canEdit = editRoles.includes(role);
  return (
    <StaffPage
      title="Plans and prices"
      description={
        <>
          A change applies to new sign-ups and to renewals. Shops already paying keep the price on
          their current period. Each change needs a reason and is written to the staff audit log
          first.
        </>
      }
      width="medium"
    >
      {canEdit && !creating ? (
        <Button type="button" onClick={() => setCreating(true)}>
          New plan
        </Button>
      ) : null}
      {creating ? (
        <Card className="space-y-3 p-4">
          <h2 className="text-lg font-semibold">New plan</h2>
          <NewPlanForm onDone={() => setCreating(false)} />
        </Card>
      ) : null}
      {plans.isPending ? <Skeleton className="h-40 w-full" /> : null}
      {plans.error ? (
        <QueryError message={plans.error.message} onRetry={() => void plans.refetch()} />
      ) : null}
      <div className="grid gap-4 md:grid-cols-2">
        {plans.data?.plans.map((plan) => (
          <PlanCard key={plan.code} plan={plan} canEdit={canEdit} />
        ))}
      </div>
    </StaffPage>
  );
}
