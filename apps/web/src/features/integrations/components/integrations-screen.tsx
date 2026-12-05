'use client';
import { useState } from 'react';

import { QueryError } from '@dakly/ui/query-error';

import { useChannelConnections } from '../api/channel-connections';
import { useSmsSenderIds } from '../api/sms-sender-ids';
import { ChannelCard } from './channel-card';
import { IntegrationsLoading } from './integrations-loading';
import { SmsSenderCard } from './waiting-cards';
import { WebsiteChatCard } from './website-chat-card';
import { WhatsAppCard } from './whatsapp-card';
import { smsAvailable } from '@/lib/messaging-channels';
import { useSessionContext } from '@/lib/session-context';

export function IntegrationsScreen() {
  const { data: session } = useSessionContext();
  const connections = useChannelConnections();
  const senders = useSmsSenderIds();
  const [notice, setNotice] = useState<string | null>(null);
  const failed = connections.error ?? senders.error;
  if (failed)
    return (
      <main className="mx-auto w-full max-w-7xl px-4 py-6 md:px-8 lg:px-12">
        <QueryError
          message={failed.message}
          onRetry={() => {
            void connections.refetch();
            if (smsAvailable) void senders.refetch();
          }}
        />
      </main>
    );
  if (!connections.data || (smsAvailable && !senders.data)) return <IntegrationsLoading />;
  const items = connections.data.items;
  const connected = items.filter(({ status }) => status !== 'disconnected').length;
  const canEdit = Boolean(session?.currentStore?.canEditStoreSettings);
  return (
    <main className="mx-auto w-full max-w-7xl space-y-6 px-4 py-6 md:px-8 lg:px-12">
      <div>
        <h1 className="text-page font-bold tracking-tight">Integrations</h1>
        <p className="mt-1 text-sm text-text-muted">
          Connect your Facebook Page, Instagram and WhatsApp so customer messages come into Dakly on
          their own.
        </p>
      </div>
      <div className="flex items-baseline justify-between gap-4">
        <h2 className="text-lg font-semibold">Messaging and social</h2>
        <p className="text-sm text-text-muted">{connected} connected</p>
      </div>
      {notice ? (
        <p role="status" className="rounded-md bg-success-soft p-3 text-sm text-success">
          {notice}
        </p>
      ) : null}
      <div className="space-y-4">
        <ChannelCard
          kind="facebook_page"
          connections={items}
          canEdit={canEdit}
          onNotice={setNotice}
        />
        <ChannelCard kind="instagram" connections={items} canEdit={canEdit} onNotice={setNotice} />
        <WebsiteChatCard canEdit={canEdit} />
        <WhatsAppCard connections={items} canEdit={canEdit} onNotice={setNotice} />
        <SmsSenderCard sender={senders.data?.items[0]} />
      </div>
    </main>
  );
}
