import Link from 'next/link';

import { abuseReportReviewRoles } from '@dakly/contracts/admin';
import type { StaffIdentity } from '@dakly/contracts/staff-auth';

export function StaffNav({ role }: { role: StaffIdentity['role'] }) {
  return (
    <nav className="flex flex-wrap gap-4">
      {['support', 'super_admin'].includes(role) ? (
        <Link href="/account-recovery" className="text-action underline">
          Recover shop account
        </Link>
      ) : null}
      <Link href="/shops" className="text-action underline">
        Shops
      </Link>
      {['support', 'super_admin'].includes(role) ? (
        <Link href="/data-requests" className="text-action underline">
          Data requests
        </Link>
      ) : null}
      {abuseReportReviewRoles.includes(role) ? (
        <Link href="/abuse-reports" className="text-action underline">
          Abuse reports
        </Link>
      ) : null}
      <Link href="/support" className="text-action underline">
        Support access
      </Link>
      {['super_admin', 'ops', 'analyst'].includes(role) ? (
        <Link href="/operations" className="text-action underline">
          Operations
        </Link>
      ) : null}
      {['super_admin', 'ops'].includes(role) ? (
        <Link href="/announcements" className="text-action underline">
          Announcements
        </Link>
      ) : null}
      {['super_admin', 'finance', 'analyst'].includes(role) ? (
        <Link href="/plans" className="text-action underline">
          Plans and prices
        </Link>
      ) : null}
      {['super_admin', 'finance', 'analyst'].includes(role) ? (
        <Link href="/pricing" className="text-action underline">
          AI packs and credits
        </Link>
      ) : null}
      {['super_admin', 'finance', 'analyst'].includes(role) ? (
        <Link href="/reconciliation" className="text-action underline">
          Reconciliation
        </Link>
      ) : null}
      {role === 'super_admin' ? (
        <>
          <Link href="/staff" className="text-action underline">
            Staff accounts
          </Link>
          <Link href="/audit" className="text-action underline">
            Staff audit history
          </Link>
        </>
      ) : null}
    </nav>
  );
}
