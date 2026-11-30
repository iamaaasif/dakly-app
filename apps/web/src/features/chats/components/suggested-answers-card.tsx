import { useState } from 'react';

import type { AnswerSuggestionItem } from '@dakly/contracts/ai-answer-suggestions';
import { Badge } from '@dakly/ui/badge';
import { Button } from '@dakly/ui/button';
import { QueryError } from '@dakly/ui/query-error';
import { Skeleton } from '@dakly/ui/skeleton';
import { useToast } from '@dakly/ui/toast';

import {
  useApproveSuggestedAnswer,
  useDismissSuggestedAnswer,
  useSuggestedAnswers,
} from '../api/suggested-answers';
import { EditSuggestedAnswerDialog } from './edit-suggested-answer-dialog';

// What Dakly drafted from replies your team gave after it handed a chat over. Nothing is learned
// until you approve it.
export function SuggestedAnswersCard({ canReview }: { canReview: boolean }) {
  const suggestions = useSuggestedAnswers();
  const [editing, setEditing] = useState<AnswerSuggestionItem | null>(null);
  if (suggestions.isPending) return <Skeleton className="h-32 w-full" />;
  if (suggestions.isError)
    return (
      <QueryError message={suggestions.error.message} onRetry={() => void suggestions.refetch()} />
    );
  const { items } = suggestions.data;
  return (
    <section aria-labelledby="suggested-answers-title" className="space-y-3">
      <div>
        <h2 id="suggested-answers-title" className="font-semibold">
          Suggested answers from your team’s replies
        </h2>
        <p className="text-sm text-text-muted">
          After Dakly hands a chat to you and you reply, it drafts an answer here. Dakly learns it
          only when you approve.
        </p>
      </div>
      {items.length === 0 ? (
        <p className="text-text-muted">No suggestions yet.</p>
      ) : (
        <ul className="space-y-3">
          {items.map((item) => (
            <SuggestionRow
              key={item.id}
              item={item}
              canReview={canReview}
              onEdit={() => setEditing(item)}
            />
          ))}
        </ul>
      )}
      {editing ? (
        <EditSuggestedAnswerDialog item={editing} onDone={() => setEditing(null)} />
      ) : null}
    </section>
  );
}

type SuggestionRowProps = { item: AnswerSuggestionItem; canReview: boolean; onEdit: () => void };

function SuggestionRow({ item, canReview, onEdit }: SuggestionRowProps) {
  const approve = useApproveSuggestedAnswer();
  const dismiss = useDismissSuggestedAnswer();
  const toast = useToast();
  const busy = approve.isPending || dismiss.isPending;
  const fail = (error: Error) => toast(error.message);
  return (
    <li className="space-y-2 rounded-lg border border-border bg-surface p-3">
      <p className="text-sm text-text-muted">When a customer asks</p>
      <p className="font-medium">{item.question}</p>
      <p className="rounded-md bg-primary-soft p-2 whitespace-pre-wrap">{item.answer}</p>
      {item.keywords.length > 0 ? (
        <p className="flex flex-wrap gap-2">
          {item.keywords.slice(0, 4).map((word) => (
            <Badge key={word} variant="neutral">
              {word}
            </Badge>
          ))}
        </p>
      ) : null}
      {canReview ? (
        <div className="flex flex-wrap gap-2">
          <Button
            loading={approve.isPending}
            disabled={busy}
            onClick={() =>
              approve.mutate(
                {
                  id: item.id,
                  question: item.question,
                  answer: item.answer,
                  keywords: item.keywords,
                },
                { onError: fail },
              )
            }
          >
            Approve
          </Button>
          <Button variant="secondary" disabled={busy} onClick={onEdit}>
            Edit
          </Button>
          <Button
            variant="secondary"
            loading={dismiss.isPending}
            disabled={busy}
            onClick={() => dismiss.mutate(item.id, { onError: fail })}
          >
            Dismiss
          </Button>
        </div>
      ) : null}
    </li>
  );
}
