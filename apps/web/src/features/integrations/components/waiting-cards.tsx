import { Smartphone } from 'lucide-react';

import type { SmsSenderIdResponse } from '@dakly/contracts/sms-senders';
import { Badge } from '@dakly/ui/badge';

import { smsAvailable } from '@/lib/messaging-channels';

const senderStatus = {
  requested: { label: 'Requested', variant: 'info' },
  in_review: { label: 'In review', variant: 'info' },
  approved: { label: 'Approved', variant: 'success' },
  rejected: { label: 'Rejected', variant: 'danger' },
} as const;

function CardFrame({
  name,
  badge,
  icon,
  children,
}: {
  name: string;
  badge: React.ReactNode;
  icon: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section
      aria-label={name}
      className="flex flex-wrap items-center gap-4 rounded-lg border border-border bg-surface p-4 md:p-6"
    >
      <span className="grid size-12 shrink-0 place-items-center rounded-md bg-primary-soft text-action">
        {icon}
      </span>
      <div className="min-w-48 flex-1">
        <h3 className="flex flex-wrap items-center gap-2 text-lg font-semibold">
          {name}
          {badge}
        </h3>
        {children}
      </div>
    </section>
  );
}

// Requesting a sender name and the upload screens wait on CHN-7.
export function SmsSenderCard({ sender }: { sender: SmsSenderIdResponse | undefined }) {
  return (
    <CardFrame
      name="SMS sender"
      icon={<Smartphone aria-hidden="true" size={24} strokeWidth={1.75} />}
      badge={senderBadge(sender)}
    >
      <p className="text-sm text-text-muted">
        {smsAvailable
          ? senderNote(sender)
          : 'Sender registration and test messages are currently unavailable.'}
      </p>
    </CardFrame>
  );
}

function senderBadge(sender: SmsSenderIdResponse | undefined) {
  if (!smsAvailable) return <Badge variant="neutral">Coming soon</Badge>;
  if (!sender) return null;
  const status = senderStatus[sender.status];
  return <Badge variant={status.variant}>{status.label}</Badge>;
}

function senderNote(sender: SmsSenderIdResponse | undefined) {
  const shared = 'Your SMS go out from Dakly’s shared sender.';
  if (!sender) return shared;
  if (sender.status === 'approved') return `Your SMS go out as ${sender.senderName}.`;
  if (sender.status === 'rejected')
    return `${sender.senderName} was not approved${sender.rejectionReason ? `: ${sender.rejectionReason}` : '.'} ${shared}`;
  return `${sender.senderName} is waiting for approval. Until then your SMS go out from Dakly’s shared sender.`;
}
