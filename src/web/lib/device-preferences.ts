import { useSyncExternalStore } from 'react';

const choices = {
  chatSort: ['default', 'recent'],
  agentSteps: ['closed', 'open'],
  messageActions: ['compact', 'full'],
} as const;

export type DevicePreference = keyof typeof choices;
export type DevicePreferenceValue<Name extends DevicePreference> = (typeof choices)[Name][number];
export type ChatSort = DevicePreferenceValue<'chatSort'>;

const keys: Record<DevicePreference, string> = {
  chatSort: 'mates:chat-sort',
  agentSteps: 'mates:agent-steps',
  messageActions: 'mates:message-actions',
};
const changeEvent = 'mates:device-preference-change';

export function devicePreference<Name extends DevicePreference>(
  name: Name,
): DevicePreferenceValue<Name> {
  const allowed: readonly string[] = choices[name];
  try {
    const saved = window.localStorage.getItem(keys[name]);
    if (saved !== null && allowed.includes(saved)) return saved as DevicePreferenceValue<Name>;
  } catch {}
  return choices[name][0];
}

export function saveDevicePreference<Name extends DevicePreference>(
  name: Name,
  value: DevicePreferenceValue<Name>,
) {
  try {
    if (value === choices[name][0]) window.localStorage.removeItem(keys[name]);
    else window.localStorage.setItem(keys[name], value);
  } catch {
    throw new Error('This browser could not save this setting.');
  }
  window.dispatchEvent(new Event(changeEvent));
}

export function subscribeDevicePreferences(change: () => void) {
  const stored = new Set(Object.values(keys));
  const storage = (event: StorageEvent) => {
    if (event.key === null || stored.has(event.key)) change();
  };
  window.addEventListener(changeEvent, change);
  window.addEventListener('storage', storage);
  return () => {
    window.removeEventListener(changeEvent, change);
    window.removeEventListener('storage', storage);
  };
}

export function useDevicePreference<Name extends DevicePreference>(name: Name) {
  return useSyncExternalStore(
    subscribeDevicePreferences,
    () => devicePreference(name),
    () => choices[name][0],
  );
}
