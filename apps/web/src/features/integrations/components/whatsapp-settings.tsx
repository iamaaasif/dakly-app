'use client';
import { useState, type ReactNode } from 'react';

import { QueryError } from '@dakly/ui/query-error';
import { Skeleton } from '@dakly/ui/skeleton';

import { useChannelConnections } from '../api/channel-connections';
import { WhatsAppCard } from './whatsapp-card';
import { useSessionContext } from '@/lib/session-context';

// Store settings › WhatsApp: the number customers get your WhatsApp messages from.
export function WhatsAppSettings({ rules }: { rules: ReactNode }) {
  const { data: session } = useSessionContext();
  const connections = useChannelConnections();
  const [notice, setNotice] = useState<string | null>(null);
  if (connections.error)
    return (
      <QueryError
        message={connections.error.message}
        onRetry={() => void connections.refetch()}
        retryLabel="Retry WhatsApp"
      />
    );
  if (!connections.data) return <Skeleton className="h-40 w-full" />;
  return (
    <div className="space-y-4">
      {notice ? (
        <p role="status" className="rounded-md bg-success-soft p-3 text-sm text-success">
          {notice}
        </p>
      ) : null}
      <WhatsAppCard
        variant="settings"
        connections={connections.data.items}
        canEdit={Boolean(session?.currentStore?.canEditStoreSettings)}
        onNotice={setNotice}
      />
      {rules}
    </div>
  );
}
