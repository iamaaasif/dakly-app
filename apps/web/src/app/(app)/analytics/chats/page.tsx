import { ConversationReportScreen } from './conversation-report-screen';
import { StorePage } from '@/components/store-page';
import { requireSession } from '@/lib/require-session';

export default async function ConversationReportsPage() {
  await requireSession();
  return (
    <StorePage permission="canViewAnalytics">
      <ConversationReportScreen />
    </StorePage>
  );
}
