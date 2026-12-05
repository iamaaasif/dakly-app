'use client';
import { useRouter } from 'next/navigation';

import type { StaffIdentity } from '@dakly/contracts/staff-auth';
import { Button } from '@dakly/ui/button';
import { Card } from '@dakly/ui/card';

import { useStaffSignOut } from '../api/sign-out';
import { StaffNav } from './staff-nav';

export function StaffHome({ staff }: { staff: StaffIdentity }) {
  const signOut = useStaffSignOut();
  const router = useRouter();
  return (
    <Card className="space-y-4 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Staff home</h1>
          <p className="text-sm text-text-muted">
            {staff.name} · {staff.role.replaceAll('_', ' ')}
          </p>
        </div>
        <Button
          variant="secondary"
          loading={signOut.isPending}
          onClick={() => signOut.mutate(undefined, { onSuccess: () => router.replace('/sign-in') })}
        >
          Sign out
        </Button>
      </div>
      <StaffNav role={staff.role} />
      {signOut.error ? (
        <p role="alert" className="text-danger">
          {signOut.error.message}
        </p>
      ) : null}
    </Card>
  );
}
