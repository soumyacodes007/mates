import { useSyncExternalStore } from 'react';

const key = (agentId: string) => `mates:agent-seen:${agentId}`;
const changeEvent = 'mates:agent-seen-change';

function read(agentId: string) {
  try {
    const value = window.localStorage.getItem(key(agentId));
    return value === null ? null : Number(value);
  } catch {
    return null;
  }
}

export function markAgentSeen(agentId: string, replies: number) {
  if (read(agentId) === replies) return;
  try {
    window.localStorage.setItem(key(agentId), String(replies));
  } catch {}
  version++;
  window.dispatchEvent(new Event(changeEvent));
}

function subscribe(listener: () => void) {
  const storage = () => {
    version++;
    listener();
  };
  window.addEventListener(changeEvent, listener);
  window.addEventListener('storage', storage);
  return () => {
    window.removeEventListener(changeEvent, listener);
    window.removeEventListener('storage', storage);
  };
}

let version = 0;

export function useAgentSeen() {
  return useSyncExternalStore(
    subscribe,
    () => version,
    () => 0,
  );
}

export function agentUnread(agentId: string, replies: number | undefined) {
  if (replies === undefined) return 0;
  const seen = read(agentId);
  if (seen === null) {
    queueMicrotask(() => markAgentSeen(agentId, replies));
    return 0;
  }
  return Math.max(0, replies - seen);
}
