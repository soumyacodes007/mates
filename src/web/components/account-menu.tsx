import type { AccountTheme, AccountUser } from '../../shared/account';

export type AccountTab =
  | 'General'
  | 'Appearance'
  | 'Notifications'
  | 'Models'
  | 'Voice'
  | 'Memory'
  | 'Computer use'
  | 'Privacy & data'
  | 'Keyboard'
  | 'Limits & rules'
  | 'Telegram & WhatsApp'
  | 'Profile'
  | 'Billing'
  | 'Invite friends'
  | 'Mobile Connect'
  | 'App behavior'
  | 'Dynamic Island'
  | 'Agent dock'
  | 'Updates';
export interface AccountControls {
  user: AccountUser;
  theme: AccountTheme;
  usageData: boolean;
  traces?: boolean;
  saving: boolean;
  onSettings(tab: AccountTab, trigger?: HTMLElement): void;
  onTheme(theme: AccountTheme): Promise<void>;
  onUsageData(usageData: boolean): Promise<void>;
  onTraces(traces: boolean): Promise<void>;
}
