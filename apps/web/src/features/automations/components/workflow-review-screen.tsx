'use client';

import { Inbox } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';

import { Button } from '@dakly/ui/button';
import { Checkbox } from '@dakly/ui/checkbox';
import { EmptyState } from '@dakly/ui/empty-state';
import { PageHeader } from '@dakly/ui/page-header';
import { QueryError } from '@dakly/ui/query-error';
import { Skeleton } from '@dakly/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@dakly/ui/table';
import { useToast } from '@dakly/ui/toast';

import { useReviewAction, useReviewList } from '../api/automation-review';
import { useAutomation } from '../api/automations';
import { formatRelativeTime } from '@/lib/format-date';
import { useSessionContext } from '@/lib/session-context';

type Review = NonNullable<ReturnType<typeof useReviewList>['data']>;

function useReviewActions(id: string, onDone: () => void) {
  const action = useReviewAction(id);
  const showToast = useToast();
  const act = (kind: 'send' | 'cancel', runIds?: string[]) =>
    action.mutate(
      { action: kind, runIds },
      {
        onSuccess: ({ count }) => {
          onDone();
          const noun = count === 1 ? 'message' : 'messages';
          showToast(
            kind === 'send'
              ? `${count} ${noun} will go out shortly.`
              : `${count} ${noun} cancelled.`,
          );
        },
        onError: () => showToast('Could not do that. Try again.'),
      },
    );
  return { act, isPending: action.isPending };
}

function ReviewActions({
  chosen,
  total,
  isPending,
  act,
}: {
  chosen: string[];
  total: number;
  isPending: boolean;
  act: (kind: 'send' | 'cancel', runIds?: string[]) => void;
}) {
  const runIds = chosen.length > 0 ? chosen : undefined;
  const label = chosen.length > 0 ? `${chosen.length} selected` : `all ${total}`;
  return (
    <>
      <Button variant="secondary" disabled={isPending} onClick={() => act('cancel', runIds)}>
        {`Cancel ${label}`}
      </Button>
      <Button disabled={isPending} onClick={() => act('send', runIds)}>
        {`Send ${label}`}
      </Button>
    </>
  );
}

function ReviewBody({
  list,
  selected,
  canEdit,
  onSelect,
}: {
  list: ReturnType<typeof useReviewList>;
  selected: string[];
  canEdit: boolean;
  onSelect: (runIds: string[]) => void;
}) {
  if (list.isError)
    return (
      <QueryError message="Could not load held messages." onRetry={() => void list.refetch()} />
    );
  if (!list.data) return <Skeleton className="h-40 w-full" />;
  if (list.data.items.length === 0)
    return (
      <EmptyState
        icon={Inbox}
        title="Nothing to review"
        description="Messages from steps set to Review before sending show up here."
      />
    );
  return (
    <ReviewTable
      items={list.data.items}
      total={list.data.total}
      selected={selected}
      canEdit={canEdit}
      onSelect={onSelect}
    />
  );
}

export function WorkflowReviewScreen({ id }: { id: string }) {
  const workflow = useAutomation(id);
  const list = useReviewList(id);
  const { data: session } = useSessionContext();
  const canEdit = session?.currentStore?.canEditAutomations === true;
  const [selected, setSelected] = useState<string[]>([]);
  const { act, isPending } = useReviewActions(id, () => setSelected([]));
  const items = list.data?.items ?? [];
  const chosen = items.filter((item) => selected.includes(item.runId)).map((item) => item.runId);
  return (
    <main className="space-y-6 p-4 md:p-8">
      <PageHeader
        title="Needs review"
        description={
          <>
            {workflow.data ? `${workflow.data.name}: messages` : 'Messages'} wait here until you
            send or cancel them.{' '}
            <Link className="underline" href={`/automations/${id}/canvas`}>
              Back to the workflow
            </Link>
          </>
        }
        actions={
          canEdit && items.length > 0 ? (
            <ReviewActions
              chosen={chosen}
              total={list.data?.total ?? 0}
              isPending={isPending}
              act={act}
            />
          ) : undefined
        }
      />
      <ReviewBody list={list} selected={selected} canEdit={canEdit} onSelect={setSelected} />
    </main>
  );
}

type TableProps = {
  items: Review['items'];
  total: number;
  selected: string[];
  canEdit: boolean;
  onSelect: (runIds: string[]) => void;
};

function ReviewTable({ items, total, selected, canEdit, onSelect }: TableProps) {
  const all = items.every((item) => selected.includes(item.runId));
  return (
    <div className="space-y-2">
      <Table>
        <TableHeader>
          <TableRow>
            {canEdit && (
              <TableHead className="w-10">
                <Checkbox
                  aria-label="Select all"
                  checked={all}
                  onCheckedChange={(on) => onSelect(on === true ? items.map((i) => i.runId) : [])}
                />
              </TableHead>
            )}
            <TableHead>Person</TableHead>
            <TableHead>Message</TableHead>
            <TableHead>Waiting since</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {items.map((item) => (
            <TableRow key={item.runId}>
              {canEdit && (
                <TableCell>
                  <Checkbox
                    aria-label={`Select ${item.contactName ?? 'person'}`}
                    checked={selected.includes(item.runId)}
                    onCheckedChange={(on) =>
                      onSelect(
                        on === true
                          ? [...selected, item.runId]
                          : selected.filter((runId) => runId !== item.runId),
                      )
                    }
                  />
                </TableCell>
              )}
              <TableCell>{item.contactName ?? 'No name'}</TableCell>
              <TableCell className="max-w-md truncate" title={item.text}>
                {item.text}
              </TableCell>
              <TableCell>{formatRelativeTime(item.heldAt)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {total > items.length && (
        <p className="text-sm text-text-muted">
          Showing the first {items.length} of {total}. Send or cancel these to see the rest.
        </p>
      )}
    </div>
  );
}
