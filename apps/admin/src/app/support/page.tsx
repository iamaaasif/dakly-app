import { Suspense } from 'react';

import { SupportScreen } from '@/features/support/components/support-screen';
import { requireStaff } from '@/lib/require-staff';
import { StaffPageSkeleton } from '@/platform/layout/staff-skeleton';

export default async function Page() {
  const staff = await requireStaff();
  return (
    <Suspense fallback={<StaffPageSkeleton label="Loading support…" />}>
      <SupportScreen canBreakGlass={staff.role === 'super_admin'} />
    </Suspense>
  );
}
