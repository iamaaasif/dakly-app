import { useState } from 'react';

import type { FollowUp, FollowUpAssignee } from '@dakly/contracts/customer-follow-ups';
import { Badge } from '@dakly/ui/badge';
import { Button } from '@dakly/ui/button';

import { useChangeFollowUp, useFollowUpAssignees, useFollowUps } from '../api/follow-ups';
import { FollowUpAssigneeSelect, FollowUpForm } from './follow-up-form';
import { LoadMore, PartEmpty, PartError, RowsSkeleton } from './profile-parts';
import { formatDateTime } from '@/lib/format-date';
import { useSessionContext } from '@/lib/session-context';

const oneDay = 24 * 60 * 60 * 1000;

export function ProfileFollowUps({ contactId, canEdit }: { contactId: string; canEdit: boolean }) {
  const { data: session } = useSessionContext();
  const assignees = useFollowUpAssignees(canEdit);
  const userId = session?.user.id;

  return (
    <section aria-label="Follow-ups" className="mb-5 space-y-3 border-b border-border pb-5">
      <h2 className="text-base font-semibold">Follow-ups</h2>
      {canEdit && session ? (
        <FollowUpCreator contactId={contactId} person={session.user} assignees={assignees.data} />
      ) : null}
      {canEdit && assignees.error ? (
        <PartError error={assignees.error} onRetry={() => void assignees.refetch()} />
      ) : null}
      <FollowUpList
        contactId={contactId}
        userId={userId}
        canEdit={canEdit}
        assignees={assignees.data}
      />
    </section>
  );
}

function FollowUpCreator({
  contactId,
  person,
  assignees,
}: {
  contactId: string;
  person: { id: string; name: string };
  assignees?: FollowUpAssignee[];
}) {
  const [creating, setCreating] = useState(false);
  if (!creating)
    return (
      <Button variant="secondary" onClick={() => setCreating(true)}>
        Add follow-up
      </Button>
    );
  return (
    <FollowUpForm
      contactId={contactId}
      userId={person.id}
      assignees={assignees ?? [{ userId: person.id, name: person.name }]}
      onClose={() => setCreating(false)}
    />
  );
}

type FollowUpListProps = {
  contactId: string;
  userId?: string;
  canEdit: boolean;
  assignees?: FollowUpAssignee[];
};

function FollowUpList({ contactId, userId, canEdit, assignees }: FollowUpListProps) {
  const followUps = useFollowUps(contactId);
  if (followUps.error)
    return <PartError error={followUps.error} onRetry={() => void followUps.refetch()} />;
  if (followUps.isPending) return <RowsSkeleton label="Loading follow-ups" rows={2} />;
  const rows = followUps.data.pages.flatMap(({ items }) => items);
  if (!rows.length) return <PartEmpty>No follow-ups yet.</PartEmpty>;
  return (
    <>
      <ul className="space-y-2">
        {rows.map((item) => (
          <FollowUpRow
            key={item.id}
            item={item}
            contactId={contactId}
            canAssign={canEdit}
            canChange={canEdit || Boolean(userId && userId === item.assigneeUserId)}
            assignees={assignees}
          />
        ))}
      </ul>
      <LoadMore
        hasNext={followUps.hasNextPage}
        loading={followUps.isFetchingNextPage}
        onMore={() => void followUps.fetchNextPage()}
      />
    </>
  );
}

const statusLabels = { open: 'Open', done: 'Done', cancelled: 'Cancelled' } as const;

type FollowUpRowProps = {
  item: FollowUp;
  contactId: string;
  canAssign: boolean;
  canChange: boolean;
  assignees?: FollowUpAssignee[];
};

function FollowUpRow({ item, contactId, canAssign, canChange, assignees }: FollowUpRowProps) {
  const change = useChangeFollowUp(contactId, item.id);
  return (
    <li className="space-y-2 rounded-lg border border-border p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-medium break-words">{item.title}</p>
          <p className="text-sm text-text-muted">{item.assigneeName ?? 'Unassigned'}</p>
          <p className="text-sm text-text-muted">{followUpDate(item)}</p>
        </div>
        <Badge>{statusLabels[item.status]}</Badge>
      </div>
      {item.status === 'open' && canChange ? (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="secondary"
            disabled={change.isPending}
            onClick={() => change.mutate({ action: 'complete' })}
          >
            Mark done
          </Button>
          <Button
            size="sm"
            variant="secondary"
            disabled={change.isPending}
            onClick={() =>
              change.mutate({
                action: 'snooze',
                dueAt: new Date(
                  Math.max(Date.now(), Date.parse(item.dueAt ?? '') || 0) + oneDay,
                ).toISOString(),
              })
            }
          >
            Snooze 1 day
          </Button>
          {canAssign && assignees ? (
            <div className="w-full sm:w-52">
              <FollowUpAssigneeSelect
                assignees={assignees}
                disabled={change.isPending}
                value={item.assigneeUserId}
                control={{ 'aria-label': `Assign ${item.title}` }}
                onChange={(assigneeUserId) => change.mutate({ action: 'assign', assigneeUserId })}
              />
            </div>
          ) : null}
        </div>
      ) : null}
      {change.error ? (
        <p role="alert" className="text-sm text-danger">
          {change.error.message}
        </p>
      ) : null}
    </li>
  );
}

function followUpDate(item: FollowUp) {
  if (item.doneAt) return `Completed ${formatDateTime(item.doneAt)}`;
  return item.dueAt ? `Due ${formatDateTime(item.dueAt)}` : 'No due date';
}
