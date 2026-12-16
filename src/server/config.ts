import 'dotenv/config';
import { isAbsolute, resolve } from 'node:path';
import type { Configuration } from '../shared/contracts.ts';
import { z } from 'zod';
import { serverNetwork } from './network.ts';

export const { port, host, publicOrigin, authToken, accessOrigin } = serverNetwork(process.env);
export const desktopMode = process.env.NOD_DESKTOP === 'true';
export const ownerId = desktopMode
  ? z.uuid().parse(process.env.NOD_DESKTOP_OWNER_ID).toLowerCase()
  : 'local-development';
export const dataRoot = resolve(process.env.NOD_DATA_ROOT || '.local');
export const databaseUrl = process.env.DATABASE_URL || undefined;
export const daytonaConfig = {
  apiKey: process.env.DAYTONA_API_KEY || undefined,
  apiUrl: process.env.DAYTONA_API_URL || undefined,
  target: process.env.DAYTONA_TARGET || undefined,
  snapshot: process.env.DAYTONA_SNAPSHOT || undefined,
};
export const boatConfig = {
  apiKey: process.env.BOAT_API_KEY || undefined,
  apiUrl: process.env.BOAT_API_URL || undefined,
};
export const localCuaBinary = process.env.MATES_LOCAL_CUA_BIN || undefined;
export const localCuaEnabled = process.env.MATES_LOCAL_CUA === 'true';
export const agentPhoneConfig = {
  apiUrl: process.env.AGENTPHONE_URL || undefined,
  apiKey: process.env.AGENTPHONE_API_KEY || undefined,
  webhookSecret: process.env.AGENTPHONE_WEBHOOK_SECRET || undefined,
  ownerNumbers: (process.env.MATES_OWNER_PHONES || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean),
  agentId: process.env.MATES_PHONE_AGENT_ID || undefined,
  strangerTools: (process.env.MATES_PHONE_STRANGER_TOOLS || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean),
};
export const demoModeEnabled = process.env.MATES_DEMO_MODE === 'true';
export const zeroLlmApprovalsEnabled = process.env.MATES_ZERO_LLM_APPROVALS !== 'false';
export const infisicalConfig = {
  apiUrl: process.env.INFISICAL_API_URL || undefined,
  proxyUrl: process.env.INFISICAL_PROXY_URL || undefined,
  token: process.env.INFISICAL_TOKEN || undefined,
  projectId: process.env.INFISICAL_PROJECT_ID || undefined,
  environment: process.env.INFISICAL_ENVIRONMENT || 'prod',
};
export const webRoot = resolve(process.env.NOD_WEB_ROOT || 'dist/web');
export const desktopAccess = desktopMode
  ? { token: process.env.NOD_DESKTOP_AUTH_TOKEN || '' }
  : undefined;
if (
  desktopAccess &&
  (host !== '127.0.0.1' ||
    publicOrigin !== `http://127.0.0.1:${port}` ||
    !/^[A-Za-z0-9_-]{43,}$/.test(desktopAccess.token) ||
    !isAbsolute(process.env.NOD_DATA_ROOT || '') ||
    (process.env.NOD_WEB_ROOT !== undefined && !isAbsolute(process.env.NOD_WEB_ROOT)))
)
  throw new Error('Desktop runtime configuration is incomplete.');
const runtimeEnvironment = process.env.NOD_ENVIRONMENT || 'development';
export const developmentMode =
  runtimeEnvironment === 'development' && process.env.NODE_ENV === 'development';
export function configuration(overrides: Partial<Configuration> = {}): Configuration {
  return {
    provider: 'unconfigured',
    model: 'Unconfigured',
    llmReady: false,
    modelReconnect: false,
    integrationsReady: false,
    conversationResetEnabled:
      runtimeEnvironment === 'development' && process.env.NODE_ENV !== 'production',
    ...overrides,
  };
}
