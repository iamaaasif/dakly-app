import { z } from 'zod';

import { customerInsightSources } from '@dakly/contracts/contacts';

import { CustomerInsightsScreen } from '@/features/customer-insights/components/customer-insights-screen';
import { requireSession } from '@/lib/require-session';

const insightsQuerySchema = z.object({ source: z.enum(customerInsightSources).catch('all') });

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
  const { source } = insightsQuerySchema.parse(await searchParams);
  return <CustomerInsightsScreen source={source} />;
}
