import { redirect } from 'next/navigation';

import { SmsSettings } from '@/features/integrations/components/sms-settings';
import { WhatsAppSettings } from '@/features/integrations/components/whatsapp-settings';
import { NotificationPreferencesPanel } from '@/features/notifications/components/notification-preferences';
import { SendingRules } from '@/features/settings/components/sending-rules';
import { SettingsScreen } from '@/features/settings/components/settings-screen';
import { toSettingsTab } from '@/features/settings/settings-tab';
import { requireSession } from '@/lib/require-session';

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  await requireSession();
  const query = await searchParams;
  if (query.tab === 'extensions') redirect('/extensions');
  return (
    <SettingsScreen
      tab={toSettingsTab(query.tab)}
      sms={<SmsSettings rules={<SendingRules channel="sms" />} />}
      whatsapp={<WhatsAppSettings rules={<SendingRules channel="whatsapp" />} />}
      notifications={<NotificationPreferencesPanel />}
    />
  );
}
