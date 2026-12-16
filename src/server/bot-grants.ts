import type { AgentProfile } from '../shared/multi-agent.ts';

export function isToolAllowedForAgent(agent: Pick<AgentProfile, 'allowedTools'>, toolName: string) {
  if (!agent.allowedTools) return true;
  const normalized = toolName.trim().toLowerCase();
  return agent.allowedTools.some((pattern) => {
    const candidate = pattern.trim().toLowerCase();
    if (candidate === '*') return true;
    if (candidate.endsWith('*')) return normalized.startsWith(candidate.slice(0, -1));
    return normalized === candidate;
  });
}

export function filterToolsForAgent<T extends { name: string }>(
  agent: Pick<AgentProfile, 'allowedTools'>,
  tools: readonly T[],
): T[] {
  if (!agent.allowedTools) return [...tools];
  return tools.filter((tool) => isToolAllowedForAgent(agent, tool.name));
}

export function assertToolAllowedForAgent(
  agent: Pick<AgentProfile, 'allowedTools' | 'name'>,
  toolName: string,
) {
  if (!isToolAllowedForAgent(agent, toolName)) {
    throw Object.assign(new Error(`Tool ${toolName} is not granted to agent ${agent.name}.`), {
      statusCode: 403,
    });
  }
}
