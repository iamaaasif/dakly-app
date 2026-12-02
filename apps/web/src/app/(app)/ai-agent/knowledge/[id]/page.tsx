import { KnowledgeEditor } from '@/features/chats/components/knowledge-editor';
import { requireSession } from '@/lib/require-session';

export default async function EditKnowledgePage({ params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession();
  if (!session.currentStore?.canViewChats)
    return (
      <p role="status" className="p-6">
        You do not have AI Agent access in this shop.
      </p>
    );
  return <KnowledgeEditor id={(await params).id} />;
}
