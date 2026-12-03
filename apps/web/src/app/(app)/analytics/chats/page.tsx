import { analyticsViewSchema } from '@dakly/contracts/analytics';

import { ConversationReportScreen } from './conversation-report-screen';
import { StorePage } from '@/components/store-page';
import { requireSession } from '@/lib/require-session';

export default async function ConversationReportsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireSession();
  const view = analyticsViewSchema.safeParse(await searchParams);
  return (
    <StorePage permission="canViewAnalytics">
      <ConversationReportScreen view={view.success ? view.data : analyticsViewSchema.parse({})} />
    </StorePage>
  );
}
