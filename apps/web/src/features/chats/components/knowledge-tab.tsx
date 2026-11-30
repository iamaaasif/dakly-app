import { Plus } from 'lucide-react';
import Link from 'next/link';

import { buttonVariants } from '@dakly/ui/button';
import { QueryError } from '@dakly/ui/query-error';
import { Skeleton } from '@dakly/ui/skeleton';

import { knowledgeNewHref } from '../agent-tabs';
import { useKnowledgeItems } from '../api/knowledge-items';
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
        <div className="flex flex-col items-center gap-3 min-h-[25rem] justify-center rounded-lg border border-border bg-surface px-4 py-16 text-center">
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

export function AddKnowledgeLink() {
  return (
    <Link href={knowledgeNewHref} className={buttonVariants()}>
      <Plus aria-hidden="true" size={16} strokeWidth={1.75} />
      Add Knowledge
    </Link>
  );
}
