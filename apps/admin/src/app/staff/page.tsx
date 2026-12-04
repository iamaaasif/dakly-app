import { redirect } from 'next/navigation';
import { Suspense } from 'react';

import { StaffRoster } from '@/features/staff-roster/components/staff-roster';
import { requireStaff } from '@/lib/require-staff';

export default async function Page() {
  const staff = await requireStaff();
  if (staff.role !== 'super_admin') redirect('/');
  return (
    <Suspense fallback={<p role="status">Loading staff accounts…</p>}>
      <StaffRoster />
    </Suspense>
  );
}
