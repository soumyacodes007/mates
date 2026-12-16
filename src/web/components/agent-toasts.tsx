import { useEffect, useRef, useState } from 'react';
import type { AttentionItem } from '../../shared/multi-agent';
import { usePageData } from '../hooks/use-page-data';
import { agentPath, botImage, roomPath, type AgentChannel, type AgentProfile } from '../lib/agents';
import { navigate } from '../lib/navigation';
import { LineIcon } from './line-icons';
import { Button } from './ui';

interface Toast {
  key: string;
  name: string;
  body: string;
  action: 'Open' | 'Review';
  to: string;
  species?: string;
  attentionId?: string;
}

interface Seen {
  replies: Map<string, number>;
  attention: Set<string>;
  main: number | undefined;
}

const shown = 3;
const lifetime = 10_000;

function line(text: string) {
  const value = text.replace(/\s+/g, ' ').trim();
  return value.length > 160 ? `${value.slice(0, 159)}…` : value;
}

function attentionBody(item: AttentionItem) {
  if (item.kind === 'approval') return `Needs your approval: ${item.title}`;
  if (item.kind === 'credentials') return 'Needs you to sign in';
  return 'Waiting for your answer';
}

export function AgentToasts({
  path,
  agents,
  agentsLoaded,
  rooms,
  mainUnread,
  mainLatest,
}: {
  path: string;
  agents: AgentProfile[];
  agentsLoaded: boolean;
  rooms: AgentChannel[];
  mainUnread: number | undefined;
  mainLatest: string | undefined;
}) {
  const attention = usePageData<{ items: AttentionItem[] }>('/api/attention').data?.items;
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [held, setHeld] = useState(false);
  const seen = useRef<Seen | null>(null);
  const current = useRef(path);
  current.current = path;

  useEffect(() => {
    if (!agentsLoaded || !attention) return;
    const previous = seen.current;
    seen.current = {
      replies: new Map(agents.map((agent) => [agent.id, agent.latest?.replies ?? 0])),
      attention: new Set(attention.map((item) => item.id)),
      main: mainUnread ?? previous?.main,
    };
    if (!previous) return;
    const here = current.current;
    const main = agents.find((agent) => agent.isDefault);
    const next: Toast[] = [];
    for (const agent of agents) {
      const replies = agent.latest?.replies;
      if (agent.isDefault || agent.archivedAt || !agent.latest || replies === undefined) continue;
      const before = previous.replies.get(agent.id);
      if (before === undefined || replies <= before) continue;
      const to = agentPath(agent);
      if (to === here) continue;
      next.push({
        key: `reply:${agent.id}:${replies}`,
        name: agent.name,
        species: agent.avatar.species,
        body: line(agent.latest.text),
        action: 'Open',
        to,
      });
    }
    if (
      main &&
      here !== '/' &&
      mainUnread !== undefined &&
      previous.main !== undefined &&
      mainUnread > previous.main &&
      mainLatest
    )
      next.push({
        key: `reply:${main.id}:${mainUnread}`,
        name: main.name,
        species: main.avatar.species,
        body: line(mainLatest),
        action: 'Open',
        to: '/',
      });
    for (const item of attention) {
      if (previous.attention.has(item.id)) continue;
      const room = item.channelId ? rooms.find((entry) => entry.id === item.channelId) : undefined;
      const agent = room
        ? undefined
        : agents.find((entry) => (item.agentId ? entry.id === item.agentId : entry.isDefault));
      const to = room ? roomPath(room) : agent ? agentPath(agent) : '/';
      if (to === here) continue;
      next.push({
        key: `attention:${item.id}`,
        name: room?.name ?? agent?.name ?? 'Mates',
        species: room ? undefined : agent?.avatar.species,
        body: attentionBody(item),
        action: 'Review',
        to,
        attentionId: item.id,
      });
    }
    if (next.length)
      setToasts((list) =>
        [...list.filter((toast) => !next.some((item) => item.key === toast.key)), ...next].slice(
          -shown,
        ),
      );
  }, [agents, agentsLoaded, attention, rooms, mainUnread, mainLatest]);

  useEffect(() => {
    setToasts((list) => {
      const kept = list.filter(
        (toast) =>
          toast.to !== path &&
          (!toast.attentionId ||
            !attention ||
            attention.some((item) => item.id === toast.attentionId)),
      );
      return kept.length === list.length ? list : kept;
    });
  }, [path, attention]);

  useEffect(() => {
    if (!toasts.length || held) return;
    const timer = window.setTimeout(() => setToasts((list) => list.slice(1)), lifetime);
    return () => window.clearTimeout(timer);
  }, [toasts, held]);

  if (!toasts.length) return null;
  return (
    <section
      className="agent-toasts"
      aria-label="Notifications from your agents"
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
    >
      {toasts.map((toast) => (
        <div key={toast.key} className="agent-toast" role="status" data-analytics-private>
          {toast.species === undefined && toast.to.startsWith('/rooms/') ? (
            <span className="agent-toast-mark" aria-hidden="true">
              <LineIcon name="hash" size={18} />
            </span>
          ) : (
            <img src={botImage(toast.species, 28)} alt="" width={28} height={28} />
          )}
          <span className="agent-toast-text">
            <strong>{toast.name}</strong>
            <span>{toast.body}</span>
          </span>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setToasts((list) => list.filter((item) => item.key !== toast.key));
              navigate(toast.to);
            }}
          >
            {toast.action}
          </Button>
        </div>
      ))}
    </section>
  );
}
