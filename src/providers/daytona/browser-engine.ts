import type { BrowserAction } from '../../ports/computer.ts';

export type BrowserEngineChoice = 'lightpanda' | 'chromium';

const readOnlyActions = new Set<BrowserAction['action']>(['open', 'snapshot', 'scroll', 'wait']);

export function selectBrowserEngine(input: {
  action: BrowserAction;
  hasProfile: boolean;
  lightpandaAvailable: boolean;
}): BrowserEngineChoice {
  if (!input.lightpandaAvailable) return 'chromium';
  if (input.hasProfile) return 'chromium';
  if (input.action.readOnly && readOnlyActions.has(input.action.action)) return 'lightpanda';
  return 'chromium';
}

export function buildAgentBrowserFlags(options: {
  engine: BrowserEngineChoice;
  localProfileDir?: string;
  cacheDir?: string;
  cdpPort?: number;
}) {
  if (options.engine === 'lightpanda') {
    return ['--engine', 'lightpanda'];
  }
  const flags: string[] = [];
  if (options.localProfileDir) flags.push('--profile', options.localProfileDir);
  if (options.cacheDir) flags.push('--args', `--disk-cache-dir=${options.cacheDir}`);
  if (options.cdpPort) flags.push('--cdp', String(options.cdpPort));
  return flags;
}
