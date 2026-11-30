import { CheckCircle2, Globe } from 'lucide-react';
import { useState } from 'react';

import type { WebsiteChannel, WebsiteChannelWithKey } from '@dakly/contracts/website-channel';
import { Badge } from '@dakly/ui/badge';
import { Button } from '@dakly/ui/button';

import {
  useEnableWebsiteChannel,
  useRotateWebsiteKey,
  useUpdateWebsiteChannel,
  useWebsiteChannel,
} from '../api/website-channel';
import { NewKeyDialog } from './new-key-dialog';
import { WebsiteChatDialog } from './website-chat-dialog';
import { WebsiteSnippet } from './website-snippet';
import { formatRelativeTime } from '@/lib/format-date';

export function WebsiteChatCard({ canEdit }: { canEdit: boolean }) {
  const query = useWebsiteChannel();
  const enable = useEnableWebsiteChannel();
  const update = useUpdateWebsiteChannel();
  const rotate = useRotateWebsiteKey();
  const [isEditing, setIsEditing] = useState(false);
  const [isConfirmingKey, setIsConfirmingKey] = useState(false);
  // The key is in the answer to enable and rotate only; it is kept here until the page closes.
  const [issued, setIssued] = useState<WebsiteChannelWithKey>();
  if (!query.data) return null;
  const channel = query.data.channel ?? null;
  return (
    <section
      aria-label="Website chat"
      className="space-y-4 rounded-lg border border-border bg-surface p-4 md:p-6"
    >
      <CardHeader channel={channel} canEdit={canEdit} onEdit={() => setIsEditing(true)} />
      {channel || issued ? (
        <WebsiteChatDetails
          channel={channel ?? issued!}
          siteKey={issued?.siteKey}
          onNewKey={canEdit ? () => setIsConfirmingKey(true) : undefined}
        />
      ) : null}
      {isConfirmingKey ? (
        <NewKeyDialog
          isPending={rotate.isPending}
          error={rotate.error}
          onClose={() => setIsConfirmingKey(false)}
          onConfirm={() =>
            rotate.mutate(undefined, {
              onSuccess: (created) => {
                setIssued(created);
                setIsConfirmingKey(false);
              },
            })
          }
        />
      ) : null}
      {isEditing ? (
        <WebsiteChatDialog
          current={channel}
          onClose={() => setIsEditing(false)}
          onSave={async (settings) => {
            if (channel) return update.mutateAsync(settings);
            setIssued(await enable.mutateAsync(settings));
          }}
        />
      ) : null}
    </section>
  );
}

type DetailsProps = {
  channel: WebsiteChannel;
  siteKey: string | undefined;
  onNewKey: (() => void) | undefined;
};

function WebsiteChatDetails({ channel, siteKey, onNewKey }: DetailsProps) {
  return (
    <div className="space-y-3 border-t border-border pt-4 text-sm">
      <p>
        Works on: <strong>{channel.allowedDomains.join(', ')}</strong>
      </p>
      <p className="text-text-muted">Key ending in {channel.siteKeyHint}</p>
      <InstallStatus seenAt={channel.widgetSeenAt} />
      {siteKey ? <WebsiteSnippet siteKey={siteKey} /> : null}
      {onNewKey ? (
        <Button variant="secondary" onClick={onNewKey}>
          Make a new key
        </Button>
      ) : null}
    </div>
  );
}

function InstallStatus({ seenAt }: { seenAt: string | null }) {
  return seenAt ? (
    <p className="flex items-center gap-2 text-success">
      <CheckCircle2 aria-hidden="true" size={16} />
      Installed. Last loaded on your website: {formatRelativeTime(seenAt)}.
    </p>
  ) : (
    <p className="text-text-muted">
      Not installed yet. Paste the code on your website and open a page. This turns green when the
      chat loads.
    </p>
  );
}

function ModeBadge({ isAiLive }: { isAiLive: boolean }) {
  return (
    <Badge variant={isAiLive ? 'success' : 'info'}>{isAiLive ? 'AI live' : 'Practice mode'}</Badge>
  );
}

type HeaderProps = { channel: WebsiteChannel | null; canEdit: boolean; onEdit: () => void };

function CardHeader({ channel, canEdit, onEdit }: HeaderProps) {
  return (
    <div className="flex flex-wrap items-center gap-4">
      <span className="grid size-12 shrink-0 place-items-center rounded-md bg-primary-soft text-action">
        <Globe aria-hidden="true" size={24} strokeWidth={1.75} />
      </span>
      <div className="min-w-48 flex-1">
        <h3 className="text-lg font-semibold">Website chat</h3>
        <p className="text-sm text-text-muted">
          Let visitors on your website chat with you and the AI.
        </p>
      </div>
      {channel ? <ModeBadge isAiLive={channel.isAiLive} /> : null}
      {canEdit ? (
        <Button variant={channel ? 'secondary' : 'primary'} onClick={onEdit}>
          {channel ? 'Edit' : 'Add to your website'}
        </Button>
      ) : null}
    </div>
  );
}
