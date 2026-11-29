export type SettingsTab = 'store' | 'sms' | 'notifications';

export const toSettingsTab = (tab: string | null | undefined): SettingsTab =>
  tab === 'sms' || tab === 'notifications' ? tab : 'store';
