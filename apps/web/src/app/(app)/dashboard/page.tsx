import { HydrationBoundary } from '@tanstack/react-query';
import { redirect } from 'next/navigation';

import { dashboardQuerySchema } from '@dakly/contracts/dashboard';

import { DashboardScreen } from './dashboard-screen';
import { dashboardQuery } from '@/features/dashboard/api/dashboard';
import { dueSummaryQuery } from '@/features/due-book/api/due-summary';
import { setupChecklistQuery } from '@/features/setup-guide/api/setup-checklist';
import { SetupCard } from '@/features/setup-guide/components/setup-card';
import { requireSession } from '@/lib/require-session';
import { prefetchStoreQueries } from '@/lib/server-store-queries';
import { webSupportWhatsapp } from '@/platform/config/env';

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ period?: string | string[] }>;
}) {
  const session = await requireSession();
  if (!session.hasMemberships) redirect('/sign-up/business');
  const parsed = dashboardQuerySchema.safeParse({ period: (await searchParams).period });
  const period = parsed.success ? parsed.data.period : 30;
  const store = session.currentStore;
  const data = await prefetchStoreQueries(session, (client, request, tag) => [
    client.prefetchQuery(dashboardQuery(request, tag, period)),
    client.prefetchQuery(setupChecklistQuery(request, tag)),
    ...(store?.canViewDueBook ? [client.prefetchQuery(dueSummaryQuery(request, tag))] : []),
  ]);
  return (
    <HydrationBoundary state={data}>
      <DashboardScreen period={period} setupCard={<SetupCard />} support={webSupportWhatsapp()} />
    </HydrationBoundary>
  );
}
