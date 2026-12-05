import { Suspense } from 'react';

import { PlansScreen } from '@/features/plans/components/plans-screen';
import { requireStaff } from '@/lib/require-staff';
import { StaffPageSkeleton } from '@/platform/layout/staff-skeleton';

export default async function Page() {
  const staff = await requireStaff();
  return (
    <Suspense fallback={<StaffPageSkeleton label="Loading plans…" />}>
      <PlansScreen role={staff.role} />
    </Suspense>
  );
}
