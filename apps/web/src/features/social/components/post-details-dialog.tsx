import Image from 'next/image';
import { useState } from 'react';

import { Badge } from '@dakly/ui/badge';
import { Button } from '@dakly/ui/button';
import { Dialog } from '@dakly/ui/dialog';
import { Input } from '@dakly/ui/input';
import { Label } from '@dakly/ui/label';

import type { SocialAccount } from '../api/get-social-accounts';
import { attentionReason, canMove, statusLabels, type CalendarEntry } from '../post-calendar';
import { canOpenRetryDraft, FailedPostDraft } from './failed-post-draft';
import { postTitle } from './post-chip';
import { ViewPostLink } from './view-post-link';
import { dhakaTimeOfDay, formatShortDateTime } from '@/lib/format-date';

const targetLabels = {
  draft: 'Draft',
  waiting_approval: 'Waiting for approval',
  scheduled: 'Scheduled',
  publishing: 'Publishing',
  published: 'Published',
  failed: 'Failed',
  cancelled: 'Cancelled',
} as const;

const targetVariants = {
  draft: 'neutral',
  waiting_approval: 'neutral',
  scheduled: 'neutral',
  publishing: 'neutral',
  published: 'success',
  failed: 'danger',
  cancelled: 'neutral',
} as const;

type PostDetailsDialogProps = {
  entry: CalendarEntry;
  accounts: SocialAccount[];
  canEdit: boolean;
  // Set when the person can schedule; moving by date and time is the keyboard route for dragging.
  onMove?: (entry: CalendarEntry, scheduledFor: string) => void;
  onClose: () => void;
};

export function PostDetailsDialog({
  entry,
  accounts,
  canEdit,
  onMove,
  onClose,
}: PostDetailsDialogProps) {
  const { post } = entry;
  return (
    <Dialog
      title={`${post.kind === 'story' ? 'Story' : 'Post'} · ${statusLabels[entry.status]}`}
      open
      onClose={onClose}
    >
      <p className="break-words whitespace-pre-wrap">{post.caption?.trim() || postTitle(entry)}</p>
      {post.photos.length > 0 && (
        <ul className="mt-3 flex flex-wrap gap-2">
          {post.photos.map((photo) => (
            <li key={photo.id}>
              <Image
                src={photo.url}
                alt=""
                width={64}
                height={64}
                unoptimized
                className="size-16 rounded-md object-cover"
              />
            </li>
          ))}
        </ul>
      )}
      <ul className="mt-4 divide-y divide-border rounded-md border border-border">
        {post.targets.map((target) => (
          <PostDestination
            key={target.id}
            post={post}
            target={target}
            account={accounts.find(({ id }) => id === target.channelConnectionId)}
            canEdit={canEdit}
          />
        ))}
      </ul>
      {onMove && canMove(entry) && <MoveField entry={entry} onMove={onMove} onClose={onClose} />}
      <div className="mt-6 flex justify-end">
        <Button variant="secondary" onClick={onClose}>
          Close
        </Button>
      </div>
    </Dialog>
  );
}

type PostDestinationProps = {
  post: CalendarEntry['post'];
  target: CalendarEntry['post']['targets'][number];
  account?: SocialAccount;
  canEdit: boolean;
};

function PostDestination({ post, target, account, canEdit }: PostDestinationProps) {
  const { displayName = 'Removed account', kind } = account ?? {};
  const reason = attentionReason(post, account, target);
  const time = target.publishedAt ?? target.scheduledFor;
  const retry = canEdit && canOpenRetryDraft(target, account) ? account : null;
  return (
    <li className="space-y-1 p-3">
      <p className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium">{displayName}</span>
        <Badge variant={targetVariants[target.status]}>{targetLabels[target.status]}</Badge>
      </p>
      {time && <p className="text-sm text-text-muted">{formatShortDateTime(time)}</p>}
      <ViewPostLink permalink={target.permalink} kind={kind} />
      {reason && <p className="text-sm text-warning">{reason}</p>}
      {target.errorMessage && <p className="text-sm text-danger">{target.errorMessage}</p>}
      {retry && <FailedPostDraft post={post} target={target} accountName={retry.displayName} />}
    </li>
  );
}

type MoveFieldProps = {
  entry: CalendarEntry;
  onMove: (entry: CalendarEntry, at: string) => void;
  onClose: () => void;
};

function MoveField({ entry, onMove, onClose }: MoveFieldProps) {
  const [value, setValue] = useState(`${entry.dayKey}T${dhakaTimeOfDay(entry.at)}`);
  return (
    <div className="mt-4 flex flex-wrap items-end gap-3">
      <div className="min-w-48 flex-1 space-y-1">
        <Label htmlFor="move-post">Move to</Label>
        <Input
          id="move-post"
          type="datetime-local"
          value={value}
          onChange={(event) => setValue(event.target.value)}
        />
      </div>
      <Button
        disabled={!value}
        onClick={() => {
          onMove(entry, `${value}:00+06:00`);
          onClose();
        }}
      >
        Move
      </Button>
    </div>
  );
}
