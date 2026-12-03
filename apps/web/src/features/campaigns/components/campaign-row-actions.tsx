'use client';
import { Copy, Pause, Pencil, Play, Square, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

import type { CampaignResponse } from '@dakly/contracts/campaigns';
import { Button } from '@dakly/ui/button';
import { Dialog } from '@dakly/ui/dialog';
import { DropdownMenuItem } from '@dakly/ui/dropdown-menu';
import { RowActionsMenu } from '@dakly/ui/row-actions-menu';
import { useToast } from '@dakly/ui/toast';

import { useCopyCampaign } from '../api/campaign-results';
import { type CampaignRowAction, useCampaignRowAction } from '../api/campaign-row-actions';
import { smsAvailable } from '@/lib/messaging-channels';

const stoppable: CampaignResponse['status'][] = ['scheduled', 'sending', 'paused'];

const confirmations = {
  cancel: {
    title: 'Stop this campaign for good?',
    body: 'Messages not sent yet will not go out. This cannot be undone.',
    button: 'Stop for good',
  },
  delete: {
    title: 'Delete this draft?',
    body: 'The draft and its message are removed.',
    button: 'Delete',
  },
} as const;

export function CampaignRowActions({
  campaign,
  canEdit,
}: {
  campaign: CampaignResponse;
  canEdit: boolean;
}) {
  const canEditDraft = campaign.status === 'draft' && (campaign.channel !== 'sms' || smsAvailable);
  return (
    <div className="flex items-center justify-end gap-1">
      <Link
        href={`/campaigns/${campaign.id}`}
        aria-label={`${canEditDraft ? 'Edit' : 'Open'} ${campaign.name}`}
        className="grid size-8 place-items-center rounded-md text-text-secondary hover:bg-neutral-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
      >
        <Pencil aria-hidden="true" size={16} strokeWidth={1.75} />
      </Link>
      {canEdit ? <CampaignMenu campaign={campaign} /> : null}
    </div>
  );
}

function CampaignMenu({ campaign }: { campaign: CampaignResponse }) {
  const router = useRouter();
  const showToast = useToast();
  const action = useCampaignRowAction(campaign.id);
  const copy = useCopyCampaign(campaign.id);
  const [confirming, setConfirming] = useState<'cancel' | 'delete' | null>(null);
  const run = (kind: CampaignRowAction) =>
    action.mutate(kind, {
      onSuccess: () => setConfirming(null),
      onError: (error) => {
        setConfirming(null);
        showToast(error.message);
      },
    });
  const duplicate = () =>
    copy.mutate('duplicate', {
      onSuccess: (draft) => router.push(`/campaigns/${draft.id}`),
      onError: (error) => showToast(error.message),
    });
  const { status } = campaign;
  const canSend = campaign.channel !== 'sms' || smsAvailable;
  return (
    <>
      <RowActionsMenu label={`Actions for ${campaign.name}`}>
        {canSend && status === 'paused' && campaign.pauseReason === 'manual' ? (
          <DropdownMenuItem onSelect={() => run('resume')}>
            <Play aria-hidden="true" size={16} strokeWidth={1.75} /> Resume
          </DropdownMenuItem>
        ) : null}
        {status === 'sending' ? (
          <DropdownMenuItem onSelect={() => run('pause')}>
            <Pause aria-hidden="true" size={16} strokeWidth={1.75} /> Pause
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuItem onSelect={duplicate} disabled={!canSend}>
          <Copy aria-hidden="true" size={16} strokeWidth={1.75} /> Duplicate
        </DropdownMenuItem>
        {stoppable.includes(status) ? (
          <DropdownMenuItem className="text-danger" onSelect={() => setConfirming('cancel')}>
            <Square aria-hidden="true" size={16} strokeWidth={1.75} /> Stop for good
          </DropdownMenuItem>
        ) : null}
        {status === 'draft' ? (
          <DropdownMenuItem className="text-danger" onSelect={() => setConfirming('delete')}>
            <Trash2 aria-hidden="true" size={16} strokeWidth={1.75} /> Delete
          </DropdownMenuItem>
        ) : null}
      </RowActionsMenu>
      {confirming ? (
        <ConfirmDialog
          kind={confirming}
          name={campaign.name}
          pending={action.isPending}
          onClose={() => setConfirming(null)}
          onConfirm={() => run(confirming)}
        />
      ) : null}
    </>
  );
}

function ConfirmDialog({
  kind,
  name,
  pending,
  onClose,
  onConfirm,
}: {
  kind: 'cancel' | 'delete';
  name: string;
  pending: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const { title, body, button } = confirmations[kind];
  return (
    <Dialog open title={title} subtitle={name} closeDisabled={pending} onClose={onClose}>
      <p className="text-text-muted">{body}</p>
      <div className="mt-4 flex justify-end gap-2">
        <Button variant="secondary" onClick={onClose}>
          Keep it
        </Button>
        <Button variant="danger" loading={pending} onClick={onConfirm}>
          {button}
        </Button>
      </div>
    </Dialog>
  );
}
