import { CustomerInsightsScreen } from '@/features/customer-insights/components/customer-insights-screen';
import { parseCustomerInsightsQuery } from '@/features/customer-insights/customer-insights-query';
import { requireSession } from '@/lib/require-session';

export default async function CustomerInsightsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await requireSession();
  if (!session.currentStore?.canViewCustomers)
    return (
      <p role="status" className="p-6">
        You need permission to view customers to see customer insights.
      </p>
    );
  const query = parseCustomerInsightsQuery(await searchParams);
  return <CustomerInsightsScreen {...query} />;
}
