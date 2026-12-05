import { useQueryClient } from '@tanstack/react-query';
import { MessageSquare } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';

import type { ChannelConnection } from '@dakly/contracts/channels';
import { Badge } from '@dakly/ui/badge';
import { Button } from '@dakly/ui/button';

import { integrationsKeys } from '../api/integrations-keys';
import { DisconnectDialog } from './disconnect-dialog';
import { WhatsAppConnectDialog } from './whatsapp-connect-dialog';
import { formatDate } from '@/lib/format-date';

const accessWarningMs = 7 * 24 * 60 * 60 * 1000;

const tierLimits: Record<string, string> = {
  TIER_50: '50 customers',
  TIER_250: '250 customers',
  TIER_1K: '1,000 customers',
  TIER_10K: '10,000 customers',
  TIER_100K: '100,000 customers',
  TIER_UNLIMITED: 'No daily limit',
};

const qualities: Record<string, { label: string; variant: 'success' | 'warning' | 'danger' }> = {
  GREEN: { label: 'Quality: high', variant: 'success' },
  YELLOW: { label: 'Quality: medium', variant: 'warning' },
  RED: { label: 'Quality: low', variant: 'danger' },
};

type WhatsAppCardProps = {
  connections: ChannelConnection[];
  canEdit: boolean;
  onNotice: (message: string) => void;
  // Settings is the design's home for the number; Integrations keeps a summary card.
  variant?: 'integration' | 'settings';
};

export function WhatsAppCard({
  connections,
  canEdit,
  onNotice,
  variant = 'integration',
}: WhatsAppCardProps) {
  const inSettings = variant === 'settings';
  const [connecting, setConnecting] = useState(false);
  const [disconnecting, setDisconnecting] = useState<ChannelConnection | null>(null);
  const mine = connections.filter(
    ({ kind, status }) => kind === 'whatsapp' && status !== 'disconnected',
  );
  return (
    <section
      aria-label={inSettings ? 'WhatsApp Business number' : 'WhatsApp'}
      className="rounded-lg border border-border bg-surface p-4 md:p-6"
    >
      <CardHeader
        inSettings={inSettings}
        hasNumber={mine.length > 0}
        canEdit={canEdit}
        onConnect={() => setConnecting(true)}
      />
      {mine.length ? (
        <ul
          className={inSettings ? 'mt-4 space-y-3' : 'mt-4 space-y-3 border-t border-border pt-4'}
        >
          {mine.map((connection) => (
            <WhatsAppNumber
              key={connection.id}
              connection={connection}
              canEdit={canEdit}
              showQuality={!inSettings}
              onReconnect={() => setConnecting(true)}
              onDisconnect={() => setDisconnecting(connection)}
            />
          ))}
        </ul>
      ) : null}
      <WhatsAppDialogs
        connecting={connecting}
        disconnecting={disconnecting}
        onConnectClose={() => setConnecting(false)}
        onDisconnectClose={() => setDisconnecting(null)}
        onNotice={onNotice}
      />
    </section>
  );
}

function TemplatesLink() {
  return (
    <Link
      href="/integrations/whatsapp-templates"
      className="inline-flex min-h-10 items-center text-sm font-semibold text-action underline"
    >
      Message templates
    </Link>
  );
}

type WhatsAppNumberProps = {
  showQuality: boolean;
  connection: ChannelConnection;
  canEdit: boolean;
  onReconnect: () => void;
  onDisconnect: () => void;
};

function WhatsAppNumber(props: WhatsAppNumberProps) {
  const { connection, canEdit, showQuality, onReconnect, onDisconnect } = props;
  const { needsReconnect, expiring, note } = accessDetails(connection);
  const quality = showQuality ? qualityOf(connection) : undefined;
  return (
    <li className="rounded-md border border-border p-3">
      <div className="flex flex-wrap items-center gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-full bg-success-soft text-success">
          <MessageSquare aria-hidden="true" size={18} strokeWidth={1.75} />
        </span>
        <div className="min-w-48 flex-1">
          <p className="flex flex-wrap items-center gap-2 font-semibold">
            <span className="wrap-anywhere">{connection.displayName}</span>
            <Badge variant={needsReconnect ? 'warning' : 'success'}>
              {needsReconnect ? 'Needs reconnect' : 'Connected'}
            </Badge>
            {quality ? <Badge variant={quality.variant}>{quality.label}</Badge> : null}
          </p>
          <p className="text-sm text-text-muted">{note}</p>
        </div>
        {canEdit && (
          <WhatsAppNumberActions
            needsReconnect={needsReconnect}
            expiring={expiring}
            onReconnect={onReconnect}
            onDisconnect={onDisconnect}
          />
        )}
      </div>
      {needsReconnect ? null : <DailyLimit tier={connection.whatsapp?.messagingTier} />}
    </li>
  );
}

function WhatsAppNumberActions({
  needsReconnect,
  expiring,
  onReconnect,
  onDisconnect,
}: Pick<WhatsAppNumberProps, 'onReconnect' | 'onDisconnect'> & {
  needsReconnect: boolean;
  expiring: boolean;
}) {
  return (
    <div className="flex gap-2">
      {(needsReconnect || expiring) && (
        <Button variant={needsReconnect ? 'primary' : 'secondary'} onClick={onReconnect}>
          Reconnect
        </Button>
      )}
      <Button variant="secondary" onClick={onDisconnect}>
        Disconnect
      </Button>
    </div>
  );
}

type WhatsAppDialogsProps = {
  connecting: boolean;
  disconnecting: ChannelConnection | null;
  onConnectClose: () => void;
  onDisconnectClose: () => void;
  onNotice: (message: string) => void;
};

function WhatsAppDialogs(props: WhatsAppDialogsProps) {
  const { connecting, disconnecting, onConnectClose, onDisconnectClose, onNotice } = props;
  const client = useQueryClient();
  if (connecting)
    return (
      <WhatsAppConnectDialog
        onClose={onConnectClose}
        onConnected={() => {
          void client.invalidateQueries({ queryKey: integrationsKeys.all });
          onConnectClose();
          onNotice('WhatsApp number connected.');
        }}
      />
    );
  if (disconnecting)
    return (
      <DisconnectDialog
        connection={disconnecting}
        account="WhatsApp number"
        onClose={onDisconnectClose}
        onDisconnected={() => {
          onDisconnectClose();
          onNotice(`${disconnecting.displayName} disconnected.`);
        }}
      />
    );
  return null;
}

function numberNote(connection: ChannelConnection) {
  if (connection.status === 'needs_reconnect')
    return 'Meta no longer accepts this connection. Messages are paused until you reconnect.';
  return `${connection.whatsapp?.displayPhoneNumber ?? 'WhatsApp number'} · Verified by Meta`;
}

function accessExpiry({ status, tokenExpiresAt }: ChannelConnection) {
  if (status !== 'active' || !tokenExpiresAt) return;
  const now = new Date();
  const remaining = Date.parse(tokenExpiresAt) - now.getTime();
  if (!(remaining <= accessWarningMs)) return;
  if (remaining <= 0)
    return {
      expired: true,
      note: 'WhatsApp access expired. Reconnect to keep messages coming in.',
    };
  return {
    expired: false,
    note: `WhatsApp access ends: ${formatDate(tokenExpiresAt, now.toISOString())}. Reconnect to keep messages coming in.`,
  };
}

function accessDetails(connection: ChannelConnection) {
  const expiry = accessExpiry(connection);
  return {
    needsReconnect: expiry?.expired ?? connection.status === 'needs_reconnect',
    expiring: Boolean(expiry),
    note: expiry?.note ?? numberNote(connection),
  };
}

function DailyLimit({ tier }: { tier: string | null | undefined }) {
  const limit = tier ? tierLimits[tier] : undefined;
  if (!limit) return null;
  return (
    <div className="mt-3 rounded-md bg-surface-muted p-3">
      <p className="text-xs text-text-muted">Daily limit</p>
      <p className="font-semibold">{limit}</p>
      <p className="text-xs text-text-muted">Grows as more customers reply</p>
    </div>
  );
}

type CardHeaderProps = {
  inSettings: boolean;
  hasNumber: boolean;
  canEdit: boolean;
  onConnect: () => void;
};

function CardHeader({ inSettings, hasNumber, canEdit, onConnect }: CardHeaderProps) {
  return (
    <div className="flex flex-wrap items-center gap-4">
      {inSettings ? null : (
        <span className="grid size-12 shrink-0 place-items-center rounded-md bg-primary-soft text-action">
          <MessageSquare aria-hidden="true" size={24} strokeWidth={1.75} />
        </span>
      )}
      <div className="min-w-48 flex-1">
        <h3 className="text-lg font-semibold">
          {inSettings ? 'WhatsApp Business number' : 'WhatsApp'}
        </h3>
        <p className="text-sm text-text-muted">
          The number customers get your WhatsApp messages from.
        </p>
      </div>
      {hasNumber ? <TemplatesLink /> : null}
      {canEdit && !(inSettings && hasNumber) ? (
        <Button variant={hasNumber ? 'secondary' : 'primary'} onClick={onConnect}>
          {hasNumber ? 'Add WhatsApp number' : 'Connect WhatsApp'}
        </Button>
      ) : null}
    </div>
  );
}

function qualityOf(connection: ChannelConnection) {
  const rating = connection.whatsapp?.qualityRating;
  return rating ? qualities[rating] : undefined;
}
