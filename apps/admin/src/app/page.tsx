import { StaffAlerts } from '@/features/alerts/components/staff-alerts';
import { StaffHome } from '@/features/auth/components/staff-home';
import { HomeDashboard } from '@/features/home/components/home-dashboard';
import { requireStaff } from '@/lib/require-staff';

export default async function HomePage() {
  const staff = await requireStaff();
  return (
    <main className="mx-auto max-w-6xl space-y-6 p-4 sm:p-6">
      <StaffHome staff={staff} />
      <HomeDashboard staffId={staff.id} />
      {staff.role === 'super_admin' ? <StaffAlerts /> : null}
    </main>
  );
}
