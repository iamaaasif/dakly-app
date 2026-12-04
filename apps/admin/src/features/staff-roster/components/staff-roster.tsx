'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';

import type { StaffRosterEntry, StaffRosterPage } from '@dakly/contracts/staff-roster';
import { Badge } from '@dakly/ui/badge';
import { Button } from '@dakly/ui/button';

import { StaffAccountActions } from './staff-account-actions';
import { StaffInviteGuidance } from './staff-invite-guidance';
import { adminApi } from '@/lib/api-client';
import { formatDate } from '@/lib/format-date';

const roles: Record<StaffRosterEntry['role'], string> = {
  super_admin: 'Super admin',
  support: 'Support',
  finance: 'Finance',
  ops: 'Operations',
  trust_safety: 'Trust and safety',
  analyst: 'Analyst',
};

export function StaffRoster() {
  const cursor = useSearchParams().get('cursor');
  return (
    <main className="mx-auto max-w-4xl space-y-5 p-4">
      <Link href="/" className="inline-flex min-h-10 items-center text-action underline">
        Staff home
      </Link>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-semibold">Staff accounts</h1>
        <StaffInviteGuidance />
      </div>
      <RosterResults cursor={cursor} />
    </main>
  );
}

function RosterResults({ cursor }: { cursor: string | null }) {
  const roster = useQuery({
    queryKey: ['staff-roster', cursor],
    queryFn: () =>
      adminApi<StaffRosterPage>(cursor ? `staff?cursor=${encodeURIComponent(cursor)}` : 'staff'),
  });
  if (roster.isPending) return <p role="status">Loading staff accounts…</p>;
  if (roster.isError) {
    return (
      <div className="space-y-2">
        <p role="alert" className="text-danger">
          Staff accounts could not be loaded.
        </p>
        <Button variant="secondary" loading={roster.isFetching} onClick={() => roster.refetch()}>
          Retry
        </Button>
        <RosterPagination cursor={cursor} nextCursor={null} />
      </div>
    );
  }

  return (
    <>
      {roster.data.items.length ? (
        <ul className="space-y-3">
          {roster.data.items.map((staff) => (
            <StaffCard staff={staff} key={staff.id} />
          ))}
        </ul>
      ) : (
        <p>No staff accounts on this page.</p>
      )}
      <RosterPagination cursor={cursor} nextCursor={roster.data.nextCursor} />
    </>
  );
}

function RosterPagination({
  cursor,
  nextCursor,
}: {
  cursor: string | null;
  nextCursor: string | null;
}) {
  if (!cursor && !nextCursor) return null;
  return (
    <nav aria-label="Staff roster pages" className="flex flex-wrap gap-4">
      {cursor ? (
        <Link href="/staff" className="text-action underline">
          First page
        </Link>
      ) : null}
      {nextCursor ? (
        <Link
          href={`/staff?cursor=${encodeURIComponent(nextCursor)}`}
          className="text-action underline"
        >
          Next page
        </Link>
      ) : null}
    </nav>
  );
}

function StaffCard({ staff }: { staff: StaffRosterEntry }) {
  const methods = staff.methods.map((method) =>
    method === 'passkey' ? 'Passkey' : 'Authenticator app',
  );
  return (
    <li className="space-y-3 rounded-lg border border-border bg-surface p-4 shadow-card">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 break-words">
          <h2 className="font-semibold">{staff.name}</h2>
          <p className="text-sm text-text-muted">{staff.email}</p>
        </div>
        <Badge>{accountStatus(staff)}</Badge>
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm sm:grid-cols-4">
        <div>
          <dt className="text-text-muted">Role</dt>
          <dd>{roles[staff.role]}</dd>
        </div>
        <div>
          <dt className="text-text-muted">Last sign-in</dt>
          <dd>
            {staff.lastSignInAt ? (
              <time dateTime={staff.lastSignInAt}>{formatDate(staff.lastSignInAt)}</time>
            ) : (
              'Never'
            )}
          </dd>
        </div>
        <div>
          <dt className="text-text-muted">Two-step verification</dt>
          <dd>{methods.length ? methods.join(', ') : 'Not set up'}</dd>
        </div>
        <div>
          <dt className="text-text-muted">Active sessions</dt>
          <dd>{staff.activeSessions}</dd>
        </div>
      </dl>
      <StaffAccountActions staff={staff} />
    </li>
  );
}

function accountStatus(staff: StaffRosterEntry) {
  if (staff.status === 'disabled') return 'Disabled';
  return staff.enrolled ? 'Active' : 'Awaiting enrollment';
}
