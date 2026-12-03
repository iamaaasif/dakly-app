'use client';

import type { AnalyticsView } from '@dakly/contracts/analytics';

import { ConversationReport } from '@/features/analytics/components/conversation-report';
import { useConversationCounts } from '@/features/chats/api/conversations';
import { useSessionContext } from '@/lib/session-context';

export function ConversationReportScreen({ view }: { view: AnalyticsView }) {
  const { data } = useSessionContext();
  const showInbox = data?.currentStore?.canViewChats === true;
  const queue = useConversationCounts(showInbox);
  return <ConversationReport view={view} queue={showInbox ? queue : undefined} />;
}
