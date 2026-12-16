export type SendShortcut = 'enter' | 'modifier';

const key = 'mates:send-shortcut';
const changeEvent = 'mates:send-shortcut-change';

export function sendShortcut(): SendShortcut {
  try {
    return window.localStorage.getItem(key) === 'modifier' ? 'modifier' : 'enter';
  } catch {
    return 'enter';
  }
}

export function saveSendShortcut(value: SendShortcut) {
  try {
    if (value === 'enter') window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    throw new Error('This browser could not save the send shortcut.');
  }
  window.dispatchEvent(new Event(changeEvent));
}

export function subscribeSendShortcut(change: () => void) {
  const storage = (event: StorageEvent) => {
    if (event.key === key || event.key === null) change();
  };
  window.addEventListener(changeEvent, change);
  window.addEventListener('storage', storage);
  return () => {
    window.removeEventListener(changeEvent, change);
    window.removeEventListener('storage', storage);
  };
}
