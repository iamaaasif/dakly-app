import { HydrationBoundary } from '@tanstack/react-query';
import Link from 'next/link';
import { redirect } from 'next/navigation';

import { agentHref, agentTabs } from '@/features/chats/agent-tabs';
import { agentSettingsQuery, agentUsageQuery } from '@/features/chats/api/agent-settings';
import { chatChannelsQuery } from '@/features/chats/api/chat-channels';
import { conversationsQuery } from '@/features/chats/api/conversations';
import { conversationFilters } from '@/features/chats/chat-filters';
import { chatScreenQuerySchema } from '@/features/chats/chat-screen-query';
import { ChatsScreen } from '@/features/chats/components/chats-screen';
import { requireSession } from '@/lib/require-session';
import { prefetchStoreQueries } from '@/lib/server-store-queries';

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
  const filters = conversationFilters(parsed.data);
  // The list does not wait for the channel check, and neither is fetched after the page loads.
  const data = await prefetchStoreQueries(session, (client, request, tag) => [
    client.prefetchQuery(chatChannelsQuery(request, tag)),
    // The "AI is not live" banner sits above the list; without these it appears late and pushes it down.
    client.prefetchQuery(agentSettingsQuery(request, tag)),
    client.prefetchQuery(agentUsageQuery(request, tag)),
    ...(parsed.data.channel === 'comments'
      ? []
      : [client.prefetchInfiniteQuery(conversationsQuery(request, tag, filters))]),
  ]);
  return (
    <HydrationBoundary state={data}>
      <ChatsScreen query={parsed.data} />
    </HydrationBoundary>
  );
}
