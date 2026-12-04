import Link from 'next/link';

import { CompanyReportsScreen } from '../../features/company-reports/company-reports-screen';
import { requireStaff } from '../../lib/require-staff';

export default async function CompanyReportsPage() {
  const staff = await requireStaff();
  return (
    <main className="mx-auto max-w-5xl space-y-6 p-4 sm:p-6">
      <Link href="/" className="text-action underline">
        Staff home
      </Link>
      <h1 className="text-2xl font-semibold">Company reports</h1>
      <CompanyReportsScreen staffId={staff.id} role={staff.role} />
    </main>
  );
}
