export type SettingsTab = 'stores' | 'store' | 'sms' | 'whatsapp' | 'notifications';

export const toSettingsTab = (tab: string | null | undefined): SettingsTab =>
  tab === 'stores' || tab === 'sms' || tab === 'whatsapp' || tab === 'notifications'
    ? tab
    : 'store';
