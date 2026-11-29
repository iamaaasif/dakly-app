import Link from 'next/link';
import { redirect } from 'next/navigation';

import { agentHref, agentTabs } from '@/features/chats/agent-tabs';
import { chatScreenQuerySchema } from '@/features/chats/chat-filters';
import { ChatsScreen } from '@/features/chats/components/chats-screen';
import { requireSession } from '@/lib/require-session';

export default async function ChatsPage({
  searchParams,
}: {
  searchParams: Promise<{
    tab?: string;
    channel?: string;
    post?: string;
    agent?: string;
    feedback?: string;
  }>;
}) {
  const session = await requireSession();
  if (!session.currentStore?.canViewChats)
    return (
      <p role="status" className="p-6">
        You do not have Chats access in this shop.
      </p>
    );
  const query = await searchParams;
  // Links from before the AI Agent had its own page.
  const oldTab = agentTabs.find((tab) => tab === query.agent);
  if (oldTab) redirect(agentHref({ tab: oldTab }));
  const parsed = chatScreenQuerySchema.safeParse(query);
  if (!parsed.success)
    return (
      <p role="alert" className="p-6">
        This chats address is invalid. <Link href="/chats">Open all chats</Link>.
      </p>
    );
  return <ChatsScreen query={parsed.data} />;
}
