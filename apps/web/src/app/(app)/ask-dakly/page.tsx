import { AskDaklyScreen } from '@/features/assistant/components/ask-dakly-screen';
import { requireSession } from '@/lib/require-session';

export default async function AskDaklyPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await requireSession();
  if (!session.currentStore)
    return (
      <p role="status" className="p-6">
        Choose a shop to continue.
      </p>
    );
  return <AskDaklyScreen initialThread={(await searchParams).thread} />;
}
