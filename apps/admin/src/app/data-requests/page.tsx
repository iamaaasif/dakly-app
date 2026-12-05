import { notFound } from 'next/navigation';
import { Suspense } from 'react';

import { DataRequestsScreen } from '@/features/data-requests/components/data-requests-screen';
import { requireStaff } from '@/lib/require-staff';
import { StaffPageSkeleton } from '@/platform/layout/staff-skeleton';

const allowedRoles = ['super_admin', 'support'];
const filterStatuses = ['done', 'rejected'] as const;

type PageProps = { searchParams: Promise<{ status?: string }> };

export default async function Page({ searchParams }: PageProps) {
  const staff = await requireStaff();
  if (!allowedRoles.includes(staff.role)) notFound();
  const { status } = await searchParams;
  const filter = filterStatuses.find((candidate) => candidate === status);
  return (
    <Suspense fallback={<StaffPageSkeleton label="Loading data requests…" />}>
      <DataRequestsScreen staffId={staff.id} role={staff.role} status={filter} />
    </Suspense>
  );
}
