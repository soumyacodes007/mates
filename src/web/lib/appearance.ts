import { useSyncExternalStore } from 'react';
import { currentTheme, subscribeTheme } from './theme';

export type Appearance = {
  chatColor: string;
  agentBubbles: boolean;
  background: { light: string; dark: string };
  size: number;
  font: string;
  codeFont: string;
};

export const chatColors = [
  { id: 'default', label: 'Pink', light: '', dark: '' },
  { id: 'blue', label: 'Blue', light: '#d9e6ff', dark: '#0f2f63' },
  { id: 'green', label: 'Green', light: '#d6f2e2', dark: '#0f4029' },
  { id: 'violet', label: 'Violet', light: '#e8dcff', dark: '#3a1d66' },
  { id: 'amber', label: 'Amber', light: '#fbe8c8', dark: '#4d3300' },
] as const;

export const backgrounds = [
  { id: 'default', label: 'Default', light: '', dark: '' },
  { id: 'black', label: 'Black', light: '#ffffff', dark: '#000000' },
  { id: 'warm', label: 'Warm', light: '#faf6f0', dark: '#1c1915' },
  { id: 'cool', label: 'Cool', light: '#f3f6fa', dark: '#141821' },
] as const;

export const fonts = [
  { id: 'geist', label: 'Geist', stack: '' },
  { id: 'system', label: 'System', stack: "system-ui, -apple-system, 'Segoe UI', sans-serif" },
] as const;

export const codeFonts = [
  { id: 'geist-mono', label: 'Geist Mono', stack: '' },
  { id: 'system', label: 'System', stack: "ui-monospace, 'SFMono-Regular', Consolas, monospace" },
] as const;

const key = 'mates:appearance';
const changeEvent = 'mates:appearance-change';
const defaults: Appearance = {
  chatColor: 'default',
  agentBubbles: false,
  background: { light: 'default', dark: 'default' },
  size: 100,
  font: 'geist',
  codeFont: 'geist-mono',
};

let cached: Appearance | undefined;
let webZoom = false;

function read(): Appearance {
  if (cached) return cached;
  try {
    const saved = JSON.parse(window.localStorage.getItem(key) ?? '{}') as Partial<Appearance>;
    cached = { ...defaults, ...saved, background: { ...defaults.background, ...saved.background } };
  } catch {
    cached = defaults;
  }
  return cached;
}

export function appearance() {
  return read();
}

export function saveAppearance(change: Partial<Appearance>) {
  cached = { ...read(), ...change };
  try {
    window.localStorage.setItem(key, JSON.stringify(cached));
  } catch {}
  applyAppearance();
  window.dispatchEvent(new Event(changeEvent));
}

function subscribe(listener: () => void) {
  window.addEventListener(changeEvent, listener);
  return () => window.removeEventListener(changeEvent, listener);
}

export function useAppearance() {
  return useSyncExternalStore(subscribe, read, () => defaults);
}

export function hueBubble(hue: number) {
  return currentTheme() === 'dark' ? `hsl(${hue} 55% 22%)` : `hsl(${hue} 80% 90%)`;
}

export function agentBubble(agent: { id: string; avatar: { hue?: number } }) {
  const hue =
    agent.avatar.hue ??
    (read().agentBubbles
      ? [...agent.id].reduce((total, character) => (total * 31 + character.charCodeAt(0)) % 360, 0)
      : undefined);
  return hue === undefined ? undefined : hueBubble(hue);
}

function applyAppearance() {
  const value = read();
  const theme = currentTheme();
  const root = document.documentElement.style;
  const set = (name: string, entry: string) =>
    entry ? root.setProperty(name, entry) : root.removeProperty(name);
  const color = chatColors.find((entry) => entry.id === value.chatColor);
  set('--user-bubble', color ? color[theme] : '');
  const background = backgrounds.find((entry) => entry.id === value.background[theme]);
  set('--chat-background', background ? background[theme] : '');
  set('--font-sans', fonts.find((entry) => entry.id === value.font)?.stack ?? '');
  set('--font-mono', codeFonts.find((entry) => entry.id === value.codeFont)?.stack ?? '');
  const scaled = webZoom && value.size !== 100;
  set('zoom', scaled ? `${value.size}%` : '');
  set('--interface-scale', scaled ? String(value.size / 100) : '');
}

const interfaceScale = () => (webZoom ? read().size / 100 : 1);
export const compactWidth = () => window.innerWidth / interfaceScale() <= 1100;

export function useCompactWidth() {
  useAppearance();
  return useSyncExternalStore(
    (listener) => {
      window.addEventListener('resize', listener);
      return () => window.removeEventListener('resize', listener);
    },
    compactWidth,
    () => false,
  );
}

export function initializeAppearance(zoom: boolean) {
  webZoom = zoom;
  applyAppearance();
  return subscribeTheme(applyAppearance);
}
