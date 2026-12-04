import Link from 'next/link';

import { abuseReportReviewRoles, staffRoles } from '@dakly/contracts/admin';
import type { StaffIdentity } from '@dakly/contracts/staff-auth';

type StaffRole = StaffIdentity['role'];

const billingRoles: readonly StaffRole[] = ['super_admin', 'finance', 'analyst'];

const staffLinks: { href: string; label: string; roles: readonly StaffRole[] }[] = [
  { href: '/account-recovery', label: 'Recover shop account', roles: ['support', 'super_admin'] },
  { href: '/shops', label: 'Shops', roles: staffRoles },
  { href: '/company-reports', label: 'Company reports', roles: staffRoles },
  { href: '/data-requests', label: 'Data requests', roles: ['support', 'super_admin'] },
  { href: '/abuse-reports', label: 'Abuse reports', roles: abuseReportReviewRoles },
  { href: '/support', label: 'Support access', roles: staffRoles },
  { href: '/operations', label: 'Operations', roles: ['super_admin', 'ops', 'analyst'] },
  { href: '/announcements', label: 'Announcements', roles: ['super_admin', 'ops'] },
  { href: '/plans', label: 'Plans and prices', roles: billingRoles },
  { href: '/pricing', label: 'AI packs and credits', roles: billingRoles },
  { href: '/reconciliation', label: 'Reconciliation', roles: billingRoles },
  { href: '/staff', label: 'Staff accounts', roles: ['super_admin'] },
  { href: '/audit', label: 'Staff audit history', roles: ['super_admin'] },
];

export function StaffNav({ role }: { role: StaffRole }) {
  return (
    <nav className="flex flex-wrap gap-4">
      {staffLinks
        .filter((link) => link.roles.includes(role))
        .map((link) => (
          <Link key={link.href} href={link.href} className="text-action underline">
            {link.label}
          </Link>
        ))}
    </nav>
  );
}
