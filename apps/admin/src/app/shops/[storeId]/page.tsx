import { RefundsPanel } from '@/features/refunds/components/refunds-panel';
import { ShopDetailScreen } from '@/features/shops/components/shop-detail-screen';
import { requireStaff } from '@/lib/require-staff';

const refundRoles = ['super_admin', 'finance'];

export default async function Page({ params }: { params: Promise<{ storeId: string }> }) {
  const staff = await requireStaff();
  const { storeId } = await params;
  const refunds = refundRoles.includes(staff.role) ? <RefundsPanel storeId={storeId} /> : null;
  return <ShopDetailScreen storeId={storeId} refunds={refunds} />;
}
