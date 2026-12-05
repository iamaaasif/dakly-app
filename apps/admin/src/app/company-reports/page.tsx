import Link from 'next/link';

import { companyReportMonthSchema } from '@dakly/contracts/company-reports';
import { Button } from '@dakly/ui/button';
import { Input } from '@dakly/ui/input';

import { CompanyReportsScreen } from '../../features/company-reports/company-reports-screen';
import { requireStaff } from '../../lib/require-staff';

type PageProps = { searchParams: Promise<{ month?: string | string[] }> };

export default async function CompanyReportsPage({ searchParams }: PageProps) {
  const staff = await requireStaff();
  const month = companyReportMonthSchema.safeParse((await searchParams).month).data;
  return (
    <main className="mx-auto max-w-5xl space-y-6 p-4 sm:p-6">
      <Link href="/" className="text-action underline">
        Staff home
      </Link>
      <h1 className="text-2xl font-semibold">Company reports</h1>
      <form action="/company-reports" className="flex flex-wrap items-end gap-3">
        <div className="w-full space-y-1 sm:w-auto">
          <label htmlFor="company-report-filter" className="block text-sm font-medium">
            Month
          </label>
          <Input
            id="company-report-filter"
            type="month"
            name="month"
            defaultValue={month}
            className="w-full min-w-0 sm:w-52"
            required
          />
        </div>
        <Button type="submit" variant="secondary">
          View month
        </Button>
        {month && (
          <Link href="/company-reports" className="self-center text-sm text-action underline">
            Current month
          </Link>
        )}
      </form>
      <CompanyReportsScreen staffId={staff.id} role={staff.role} month={month} />
    </main>
  );
}
