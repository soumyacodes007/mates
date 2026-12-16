export const usagePeriods = [7, 30, 90] as const;
export type UsagePeriod = (typeof usagePeriods)[number];

export const backgroundUsageKey = 'background';

export interface UsageTokens {
  input: number;
  cacheRead: number;
  cacheWrite: number;
  output: number;
}

export interface UsageAmount {
  costUsd: number;
  tokens: number;
}

export interface UsageGroup extends UsageAmount {
  key: string;
}

export interface UsageDay {
  day: string;
  providers: Array<UsageAmount & { provider: string }>;
}

export interface UsagePeriodView {
  days: UsagePeriod;
  agentId: string | null;
  start: string;
  updatedAt: string;
  collectedSince: string | null;
  sessions: number;
  costUsd: number;
  planUsd: number;
  unpriced: boolean;
  tokens: UsageTokens;
  messages: { user: number; assistant: number };
  daily: UsageDay[];
  providers: Array<UsageGroup & { sessions: number }>;
  breakdown: Record<'model' | 'agent' | 'source' | 'day', UsageGroup[]>;
}
