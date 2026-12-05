import Link from 'next/link';

import { agentViewSchema } from '@/features/chats/agent-view-schema';
import { AiAgentScreen } from '@/features/chats/components/ai-agent-screen';
import { requireSession } from '@/lib/require-session';

export default async function AiAgentPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const session = await requireSession();
  if (!session.currentStore?.canViewChats)
    return (
      <p role="status" className="p-6">
        You do not have AI Agent access in this shop.
      </p>
    );
  const view = agentViewSchema.safeParse(await searchParams);
  if (!view.success)
    return (
      <p role="alert" className="p-6">
        This AI Agent address is invalid. <Link href="/ai-agent">Open the AI Agent</Link>.
      </p>
    );
  return <AiAgentScreen view={view.data} />;
}
