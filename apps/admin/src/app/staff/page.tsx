import { redirect } from 'next/navigation';
import { Suspense } from 'react';

import { StaffRoster } from '@/features/staff-roster/components/staff-roster';
import { requireStaff } from '@/lib/require-staff';
import { ListSkeleton } from '@/platform/layout/staff-skeleton';

export default async function Page() {
  const staff = await requireStaff();
  if (staff.role !== 'super_admin') redirect('/');
  return (
    <Suspense fallback={<ListSkeleton label="Loading staff accounts…" />}>
      <StaffRoster />
    </Suspense>
  );
}
