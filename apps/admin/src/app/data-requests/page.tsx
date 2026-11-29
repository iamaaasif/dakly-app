import { notFound } from 'next/navigation';
import { Suspense } from 'react';

import { DataRequestsScreen } from '@/features/data-requests/components/data-requests-screen';
import { requireStaff } from '@/lib/require-staff';

const allowedRoles = ['super_admin', 'support'];
const filterStatuses = ['done', 'rejected'] as const;

type PageProps = { searchParams: Promise<{ status?: string }> };

export default async function Page({ searchParams }: PageProps) {
  const staff = await requireStaff();
  if (!allowedRoles.includes(staff.role)) notFound();
  const { status } = await searchParams;
  const filter = filterStatuses.find((candidate) => candidate === status);
  return (
    <Suspense fallback={<p>Loading data requests…</p>}>
      <DataRequestsScreen staffId={staff.id} role={staff.role} status={filter} />
    </Suspense>
  );
}
