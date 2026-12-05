import { Suspense } from 'react';

import { PricingScreen } from '@/features/pricing/components/pricing-screen';
import { requireStaff } from '@/lib/require-staff';
import { StaffPageSkeleton } from '@/platform/layout/staff-skeleton';

export default async function Page() {
  const staff = await requireStaff();
  return (
    <Suspense fallback={<StaffPageSkeleton label="Loading pricing…" />}>
      <PricingScreen canEdit={staff.role === 'finance' || staff.role === 'super_admin'} />
    </Suspense>
  );
}
