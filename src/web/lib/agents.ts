import { useEffect, useState, useSyncExternalStore } from 'react';
import { usePageData } from '../hooks/use-page-data';
import { api, apiResponse, errorMessage, responseError } from './api';
import { navigate } from './navigation';
import { pageDataCache } from './page-data-cache';
import type {
  AgentChannel,
  AgentHandoff,
  AgentProfile,
  AttentionItem,
  ChannelTask,
  MailboxDelivery,
} from '../../shared/multi-agent';
import type {
  Artifact,
  Message,
  MessageHistoryPage,
  SubmitMessageResponse,
} from '../../shared/contracts';
import type { MemoryArea, MemoryView } from '../../shared/memory';
import type { ModelSelection } from '../../shared/models';

export type { AgentChannel, AgentHandoff, AgentProfile, ChannelTask, MailboxDelivery, Message };

export const agentFaces = [
  'orbkin',
  'geodite',
  'espressling',
  'sandkin',
  'toadling',
  'acornel',
  'inkling',
  'lampy',
  'keycapling',
  'starjar',
  'bonsaibot',
  'lanternet',
] as const;

const faceSizes = [16, 18, 20, 22, 24, 28, 32, 42, 46, 50, 62, 72] as const;

export function botImage(species: string | undefined, size: number) {
  const face = agentFaces.includes(species as (typeof agentFaces)[number]) ? species : 'orbkin';
  const fit = faceSizes.find((value) => value >= size) ?? 72;
  return `/bots/${face}-${fit}.png`;
}

export function useAgents() {
  const page = usePageData<{ agents: AgentProfile[] }>('/api/agents');
  const agents = [...(page.data?.agents ?? [])].sort(
    (a, b) => Number(b.isDefault) - Number(a.isDefault) || a.createdAt.localeCompare(b.createdAt),
  );
  const remember = (agent: AgentProfile) =>
    page.update((current) => ({
      agents: [...(current?.agents ?? []).filter((item) => item.id !== agent.id), agent],
    }));
  return { agents, loaded: page.data !== null, refresh: page.refresh, remember };
}

export function useRooms() {
  const page = usePageData<{ channels: AgentChannel[] }>('/api/agent-channels');
  return {
    rooms: page.data?.channels ?? [],
    loaded: page.data !== null,
    refresh: page.refresh,
  };
}

let agentFocus: { agentId: string; messageId: string } | null = null;
const focusListeners = new Set<() => void>();

export function focusAgentMessage(next: typeof agentFocus) {
  agentFocus = next;
  for (const listener of focusListeners) listener();
}

export function useAgentFocus(agentId: string) {
  return useSyncExternalStore(
    (listener) => {
      focusListeners.add(listener);
      return () => focusListeners.delete(listener);
    },
    () => (agentFocus?.agentId === agentId ? agentFocus.messageId : null),
  );
}

export function openChatMessage(messageId: string, agent?: AgentProfile) {
  if (agent && !agent.isDefault) {
    focusAgentMessage({ agentId: agent.id, messageId });
    navigate(agentPath(agent));
  } else window.dispatchEvent(new CustomEvent('nod:focus-message', { detail: { messageId } }));
}

export function agentPath(agent: Pick<AgentProfile, 'isDefault' | 'slug'>) {
  return agent.isDefault ? '/' : `/agents/${agent.slug}`;
}

export function roomPath(room: Pick<AgentChannel, 'id'>) {
  return `/rooms/${room.id}`;
}

export function agentSlugFromPath(path: string) {
  const match = /^\/agents\/([a-z0-9-]+)$/.exec(path);
  return match && match[1] !== 'new' ? match[1] : null;
}

export function computerSlugFromPath(path: string) {
  return /^\/agents\/([a-z0-9-]+)\/computer$/.exec(path)?.[1] ?? null;
}

export function roomIdFromPath(path: string) {
  return /^\/rooms\/([0-9a-f-]{36})$/.exec(path)?.[1] ?? null;
}

export function isAgentsPath(path: string) {
  return (
    path === '/' ||
    path === '/agents/new' ||
    path === '/rooms/new' ||
    agentSlugFromPath(path) !== null ||
    computerSlugFromPath(path) !== null ||
    roomIdFromPath(path) !== null
  );
}

export async function createAgent(input: {
  name: string;
  instructions: string;
  species: string;
  sandboxMode: AgentProfile['sandboxMode'];
  defaultModel: ModelSelection | null;
}) {
  const result = await api<{ agent: AgentProfile }>('/api/agents', {
    method: 'POST',
    body: JSON.stringify({
      name: input.name,
      instructions: input.instructions,
      avatar: { species: input.species },
      sandboxMode: input.sandboxMode,
      ...(input.defaultModel ? { defaultModel: input.defaultModel } : {}),
    }),
  });
  return result.agent;
}

export async function updateAgent(
  id: string,
  change: Partial<
    Pick<
      AgentProfile,
      | 'name'
      | 'title'
      | 'description'
      | 'instructions'
      | 'avatar'
      | 'defaultModel'
      | 'backupModels'
      | 'memoryScope'
      | 'skillsOff'
    >
  >,
) {
  const result = await api<{ agent: AgentProfile }>(`/api/agents/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(change),
  });
  return result.agent;
}

export async function deleteAgent(id: string) {
  const response = await apiResponse(`/api/agents/${id}`, { method: 'DELETE' });
  if (!response.ok) throw await responseError(response);
}

export function useAttention() {
  const page = usePageData<{ items: AttentionItem[] }>('/api/attention');
  const { refresh } = page;
  useEffect(() => {
    const timer = window.setInterval(() => void refresh(), 10_000);
    return () => window.clearInterval(timer);
  }, [refresh]);
  return page.data?.items ?? [];
}

export function attentionFor(
  items: AttentionItem[],
  target: { agent?: AgentProfile; room?: AgentChannel },
) {
  const mine = items.filter((item) =>
    target.room
      ? item.channelId === target.room.id
      : !item.channelId &&
        (item.agentId === target.agent?.id || (!item.agentId && target.agent?.isDefault)),
  );
  if (!mine.length) return undefined;
  if (mine.every((item) => item.kind === 'approval'))
    return mine.length > 1 ? `${mine.length} approvals` : 'Approval';
  return mine.length > 1 ? `${mine.length} need you` : 'Needs you';
}

export async function stopAgent(agentId: string | null) {
  await api(agentId ? `/api/agents/${agentId}/stop` : '/api/agents/stop', { method: 'POST' });
}

export async function newAgentChat(agentId: string) {
  await api(`/api/agents/${agentId}/new-chat`, { method: 'POST' });
  pageDataCache.revalidateActive(`/api/messages?agentId=${encodeURIComponent(agentId)}`);
}

function usePolled<T>(path: string, busy: (data: T | null) => boolean) {
  const page = usePageData<T>(path);
  const { refresh } = page;
  const active = busy(page.data ?? null);
  useEffect(() => {
    if (!active) return;
    const timer = window.setInterval(() => void refresh(), 3_000);
    return () => window.clearInterval(timer);
  }, [active, refresh]);
  return page;
}

export function useAgentQueue(agentId: string) {
  const page = usePolled<{ queue: MailboxDelivery[] }>(`/api/agents/${agentId}/queue`, (data) =>
    Boolean(data?.queue.length),
  );
  return { queue: page.data?.queue ?? [], refresh: page.refresh };
}

export function useAgentHandoffs(agentId: string) {
  const page = usePolled<{ handoffs: AgentHandoff[] }>(`/api/agents/${agentId}/handoffs`, (data) =>
    Boolean(
      data?.handoffs.some(
        (item) => item.needsOwner || item.status === 'queued' || item.status === 'running',
      ),
    ),
  );
  return { handoffs: page.data?.handoffs ?? [], refresh: page.refresh };
}

export function memoryPath(target: { agent: AgentProfile } | { room: AgentChannel }) {
  if ('room' in target) return `/api/agent-channels/${target.room.id}/memory`;
  return target.agent.isDefault ? '/api/memory' : `/api/agents/${target.agent.id}/memory`;
}

export function useScopedMemory(path: string) {
  const page = usePageData<MemoryView>(path);
  const save = async (work: Promise<MemoryView>) => {
    const view = await work;
    page.update(() => view);
    return view;
  };
  return {
    memory: page.data,
    add: (area: MemoryArea, text: string) =>
      save(
        api<MemoryView>(`${path}/notes`, { method: 'POST', body: JSON.stringify({ area, text }) }),
      ),
    forget: (notePath: string) =>
      save(api<MemoryView>(`${path}/notes/${notePath}`, { method: 'DELETE' })),
  };
}

export type ChatTarget = { agentId: string } | { channelId: string };

function joinHistory(earlier: Message[], latest: MessageHistoryPage) {
  const first = latest.messages[0];
  if (!latest.hasMore || !first) return latest.messages;
  const ids = new Set(latest.messages.map((message) => message.id));
  return [
    ...earlier.filter((message) => !ids.has(message.id) && message.createdAt <= first.createdAt),
    ...latest.messages,
  ];
}

export function useScopedMessages(target: ChatTarget, active: boolean) {
  const path = `/api/messages?${new URLSearchParams(target)}`;
  const page = usePolled<MessageHistoryPage>(
    path,
    (data) => active || Boolean(data?.working || data?.verificationRequests?.length),
  );
  const latest = page.data;
  const [earlier, setEarlier] = useState<{ messages: Message[]; hasMore: boolean } | null>(null);
  const [loadingEarlier, setLoadingEarlier] = useState(false);
  const [earlierError, setEarlierError] = useState('');
  const messages = latest ? joinHistory(earlier?.messages ?? [], latest) : [];
  useEffect(() => {
    if (!latest) return;
    setEarlier((current) => {
      if (!latest.hasMore) return null;
      const ids = new Set(latest.messages.map((message) => message.id));
      return current?.messages.some((message) => ids.has(message.id))
        ? { ...current, messages: joinHistory(current.messages, latest) }
        : { messages: latest.messages, hasMore: true };
    });
  }, [latest]);
  const loadEarlier = async () => {
    const first = messages[0];
    if (!first || loadingEarlier) return;
    setLoadingEarlier(true);
    setEarlierError('');
    try {
      const next = await api<MessageHistoryPage>(
        `${path}&${new URLSearchParams({ before: first.createdAt, beforeId: first.id })}`,
      );
      setEarlier((current) => ({
        messages: [...next.messages, ...(current?.messages ?? [])],
        hasMore: next.hasMore,
      }));
    } catch (cause) {
      setEarlierError(`Earlier messages couldn’t be loaded: ${errorMessage(cause)}`);
    } finally {
      setLoadingEarlier(false);
    }
  };
  return {
    error: page.error,
    hasEarlier: Boolean(latest?.hasMore && (earlier?.hasMore ?? true)),
    loadEarlier,
    loadingEarlier,
    earlierError,
    working: page.data?.working ?? false,
    questionId: page.data?.questionId ?? null,
    messages,
    codes: page.data?.verificationRequests ?? [],
    loaded: page.data !== null,
    refresh: page.refresh,
  };
}

export async function sendToAgent(
  agentId: string,
  text: string,
  attachments: Artifact[],
  clientMessageId: string,
) {
  await api(`/api/agents/${agentId}/queue`, {
    method: 'POST',
    body: JSON.stringify({
      text,
      attachmentIds: attachments.map((artifact) => artifact.id),
      clientMessageId,
    }),
  });
}

export async function answerIn(
  target: ChatTarget,
  replyToMessageId: string,
  text: string,
  clientMessageId: string,
  answer: Record<string, unknown> = {},
) {
  await api('/api/messages', {
    method: 'POST',
    body: JSON.stringify({ text, ...target, replyToMessageId, clientMessageId, ...answer }),
  });
}

export async function sendCode(target: ChatTarget, requestId: string, text: string) {
  const result = await api<SubmitMessageResponse>('/api/messages', {
    method: 'POST',
    body: JSON.stringify({
      text,
      ...target,
      verificationRequestId: requestId,
      clientMessageId: crypto.randomUUID(),
    }),
  });
  if (result.verificationStatus === 'unavailable')
    throw new Error(
      'The result could not be confirmed. Check the sign-in or payment before trying again.',
    );
}

export async function editQueued(agentId: string, deliveryId: string, text: string) {
  await api(`/api/agents/${agentId}/queue/${deliveryId}`, {
    method: 'PATCH',
    body: JSON.stringify({ text }),
  });
}

export async function cancelQueued(agentId: string, deliveryId: string) {
  await api(`/api/agents/${agentId}/queue/${deliveryId}`, { method: 'DELETE' });
}

export async function sendQueuedNow(agentId: string, deliveryId: string) {
  await api(`/api/agents/${agentId}/queue/${deliveryId}/now`, { method: 'POST' });
}

export async function reorderQueued(agentId: string, deliveryIds: string[]) {
  await api(`/api/agents/${agentId}/queue/reorder`, {
    method: 'POST',
    body: JSON.stringify({ deliveryIds }),
  });
}

export function useRoomTasks(roomId: string) {
  const page = usePolled<{ tasks: ChannelTask[] }>(`/api/agent-channels/${roomId}/tasks`, (data) =>
    Boolean(data?.tasks.some((task) => activeTaskStatuses.includes(task.status))),
  );
  return {
    tasks: page.data?.tasks ?? [],
    loaded: page.data !== null,
    error: page.error,
    refresh: page.refresh,
  };
}

export const activeTaskStatuses: ChannelTask['status'][] = [
  'queued',
  'blocked',
  'running',
  'waiting',
];

export async function createRoom(input: {
  name: string;
  title: string;
  instructions: string;
  memberAgentIds: string[];
}) {
  const result = await api<{ channel: AgentChannel }>('/api/agent-channels', {
    method: 'POST',
    body: JSON.stringify({ ...input, leadAgentId: input.memberAgentIds[0] ?? null }),
  });
  return result.channel;
}

export async function updateRoom(
  id: string,
  change: Partial<
    Pick<AgentChannel, 'name' | 'title' | 'instructions' | 'leadAgentId' | 'isolated'>
  > & {
    addMemberAgentIds?: string[];
    removeMemberAgentIds?: string[];
    archived?: boolean;
  },
) {
  const result = await api<{ channel: AgentChannel }>(`/api/agent-channels/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(change),
  });
  return result.channel;
}

export async function postToRoom(roomId: string, text: string, clientMessageId: string) {
  await api(`/api/agent-channels/${roomId}/messages`, {
    method: 'POST',
    body: JSON.stringify({ text, clientMessageId }),
  });
}

export async function cancelRoomTask(roomId: string, taskId: string) {
  await api(`/api/agent-channels/${roomId}/tasks/${taskId}/cancel`, { method: 'POST' });
}

export async function reassignRoomTask(roomId: string, taskId: string, agentId: string) {
  await api(`/api/agent-channels/${roomId}/tasks/${taskId}/reassign`, {
    method: 'POST',
    body: JSON.stringify({ agentId }),
  });
}

export async function dismissRoomTask(roomId: string, taskId: string) {
  await api(`/api/agent-channels/${roomId}/tasks/${taskId}/dismiss`, { method: 'POST' });
}

export function cloudComputerAgent(agent: Pick<AgentProfile, 'sandboxMode'>) {
  return agent.sandboxMode === 'daytona' || agent.sandboxMode === 'boat';
}
