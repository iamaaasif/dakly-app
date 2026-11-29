'use client';

import { Inbox } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';

import { Button } from '@dakly/ui/button';
import { Checkbox } from '@dakly/ui/checkbox';
import { Dialog } from '@dakly/ui/dialog';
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
        onSettled: onDone,
        onSuccess: ({ count }) => {
          const noun = count === 1 ? 'message' : 'messages';
          showToast(
            kind === 'send'
              ? `${count} ${noun} will go out shortly.`
              : `${count} ${noun} cancelled.`,
          );
        },
        onError: (error) =>
          showToast(error instanceof Error ? error.message : 'Could not do that. Try again.'),
      },
    );
  return { act, isPending: action.isPending };
}

function ReviewActions({
  chosen,
  total,
  onAsk,
}: {
  chosen: string[];
  total: number;
  onAsk: (kind: 'send' | 'cancel') => void;
}) {
  const label = chosen.length > 0 ? `${chosen.length} selected` : `all ${total}`;
  return (
    <>
      <Button variant="secondary" onClick={() => onAsk('cancel')}>
        {`Cancel ${label}`}
      </Button>
      <Button onClick={() => onAsk('send')}>{`Send ${label}`}</Button>
    </>
  );
}

// Sending and cancelling cannot be undone, and "all" reaches past the rows the list shows.
export function ReviewConfirmDialog({
  kind,
  count,
  notShown,
  isPending,
  onConfirm,
  onClose,
}: {
  kind: 'send' | 'cancel';
  count: number;
  notShown: number;
  isPending: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const noun = count === 1 ? 'message' : 'messages';
  const verb = kind === 'send' ? 'Send' : 'Cancel';
  return (
    <Dialog title={`${verb} ${count} ${noun}?`} open closeDisabled={isPending} onClose={onClose}>
      <p>
        {kind === 'send'
          ? 'These messages go out to customers and cannot be taken back.'
          : 'These messages are never sent and the people leave the workflow.'}
        {notShown > 0 && ` This includes ${notShown} not shown here.`}
      </p>
      <div className="mt-6 flex justify-end gap-3">
        <Button variant="secondary" disabled={isPending} onClick={onClose}>
          Go back
        </Button>
        <Button
          variant={kind === 'send' ? 'primary' : 'danger'}
          loading={isPending}
          onClick={onConfirm}
        >
          {verb}
        </Button>
      </div>
    </Dialog>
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

function ReviewIntro({ id }: { id: string }) {
  const workflow = useAutomation(id);
  return (
    <>
      {workflow.data ? `${workflow.data.name}: messages` : 'Messages'} wait here until you send or
      cancel them.{' '}
      <Link className="underline" href={`/automations/${id}/canvas`}>
        Back to the workflow
      </Link>
    </>
  );
}

// A selection covers just its rows; no selection covers every held message, shown or not.
function confirmScope(chosen: string[], data: Review | undefined) {
  if (chosen.length > 0) return { count: chosen.length, notShown: 0 };
  const total = data?.total ?? 0;
  return { count: total, notShown: total - (data?.items.length ?? 0) };
}

export function WorkflowReviewScreen({ id }: { id: string }) {
  const list = useReviewList(id);
  const { data: session } = useSessionContext();
  const canEdit = session?.currentStore?.canEditAutomations === true;
  const [selected, setSelected] = useState<string[]>([]);
  const [asking, setAsking] = useState<'send' | 'cancel'>();
  const { act, isPending } = useReviewActions(id, () => {
    setSelected([]);
    setAsking(undefined);
  });
  const items = list.data?.items ?? [];
  const chosen = items.filter((item) => selected.includes(item.runId)).map((item) => item.runId);
  return (
    <main className="space-y-6 p-4 md:p-8">
      <PageHeader
        title="Needs review"
        description={<ReviewIntro id={id} />}
        actions={
          canEdit && items.length > 0 ? (
            <ReviewActions chosen={chosen} total={list.data?.total ?? 0} onAsk={setAsking} />
          ) : undefined
        }
      />
      <ReviewBody list={list} selected={selected} canEdit={canEdit} onSelect={setSelected} />
      {asking && (
        <ReviewConfirmDialog
          kind={asking}
          {...confirmScope(chosen, list.data)}
          isPending={isPending}
          onConfirm={() => act(asking, chosen.length > 0 ? chosen : undefined)}
          onClose={() => setAsking(undefined)}
        />
      )}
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
