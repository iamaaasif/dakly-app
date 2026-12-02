'use client';
import type { ReactNode } from 'react';

import { toSettingsTab, type SettingsTab } from '../settings-tab';
import { AccountStores } from './account-stores';
import { SettingsContent } from './settings-content';
import { SettingsWorkspace } from '@/components/settings-workspace';
import { useSessionContext } from '@/lib/session-context';
import { useUrlQuery } from '@/lib/use-url-query';

export function SettingsScreen({
  tab: initialTab,
  sms,
  whatsapp,
  notifications,
}: {
  tab: SettingsTab;
  sms?: ReactNode;
  whatsapp?: ReactNode;
  notifications?: ReactNode;
}) {
  const tab = useUrlQuery(initialTab, (raw) => toSettingsTab(raw.tab));
  const { data } = useSessionContext();
  let content: ReactNode;
  if (tab === 'stores') content = <AccountStores />;
  else if (tab === 'notifications') content = notifications;
  else if (!data?.currentStore?.canViewStoreSettings)
    content = <p role="status">Store details need Store settings access.</p>;
  else if (tab === 'sms') content = sms;
  else if (tab === 'whatsapp') content = whatsapp;
  else content = <SettingsContent />;

  return (
    <SettingsWorkspace active={tab} localTabs>
      {content}
    </SettingsWorkspace>
  );
}
