import { redirect } from 'next/navigation';
import { Suspense } from 'react';

import { AnnouncementsScreen } from '@/features/announcements/announcements-screen';
import { requireStaff } from '@/lib/require-staff';
import { ListSkeleton } from '@/platform/layout/staff-skeleton';

export default async function Page() {
  const staff = await requireStaff();
  if (staff.role !== 'super_admin' && staff.role !== 'ops') redirect('/');
  return (
    <Suspense fallback={<ListSkeleton label="Loading announcements…" />}>
      <AnnouncementsScreen />
    </Suspense>
  );
}
