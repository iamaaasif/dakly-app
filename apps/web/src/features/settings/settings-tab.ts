export type SettingsTab = 'store' | 'sms' | 'whatsapp' | 'notifications';

export const toSettingsTab = (tab: string | null | undefined): SettingsTab =>
  tab === 'sms' || tab === 'whatsapp' || tab === 'notifications' ? tab : 'store';
