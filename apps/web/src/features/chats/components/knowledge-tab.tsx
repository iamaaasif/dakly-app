import { QueryError } from '@dakly/ui/query-error';
import { Skeleton } from '@dakly/ui/skeleton';

import { useKnowledgeItems } from '../api/knowledge-items';
import { AddKnowledgeLink } from './add-knowledge-link';
import { AgentRobotIllustration } from './agent-robot-illustration';
import { KnowledgeTable } from './knowledge-table';
import { UnansweredQuestions } from './unanswered-questions';

export function KnowledgeTab({ canEdit }: { canEdit: boolean }) {
  const items = useKnowledgeItems();
  if (items.isPending) return <Skeleton className="h-96 w-full" />;
  if (items.isError)
    return <QueryError message={items.error.message} onRetry={() => void items.refetch()} />;
  const usable = items.data.items.filter((item) => item.status !== 'archived');
  if (usable.length === 0)
    return (
      <>
        <UnansweredQuestions canEdit={canEdit} />
        <div className="flex min-h-[25rem] flex-col items-center justify-center gap-3 rounded-lg border border-border bg-surface px-4 py-16 text-center">
          <AgentRobotIllustration />
          <h2 className="text-lg font-medium">No knowledge added yet</h2>
          <p className="text-sm text-text-muted">
            Once you add knowledge these will be visible here.
          </p>
          {canEdit ? <AddKnowledgeLink /> : null}
        </div>
      </>
    );
  return (
    <>
      <UnansweredQuestions canEdit={canEdit} />
      <KnowledgeTable items={usable} canEdit={canEdit} />
    </>
  );
}
