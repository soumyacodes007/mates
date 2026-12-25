import { memo, useState, type ReactNode } from 'react';
import { LineIcon } from './line-icons';
import { agentUnread, useAgentSeen } from '../lib/agent-seen';
import { useDevicePreference } from '../lib/device-preferences';
import { formatDayLabel, formatTime, isSameDay } from '../lib/date-format';
import { navigate } from '../lib/navigation';
import {
  activeTaskStatuses,
  agentPath,
  attentionFor,
  botImage,
  roomPath,
  useAgentQueue,
  useRoomTasks,
  type ChannelTask,
  type AgentChannel,
  type AgentProfile,
} from '../lib/agents';
import type { AttentionItem } from '../../shared/multi-agent';

export type AgentPresence = 'working' | 'waiting';

export function openChatSearch(filter?: 'files') {
  window.dispatchEvent(new CustomEvent('nod:open-search', { detail: filter }));
}

const plain = (text: string) =>
  text
    .replace(/[#*_`>[\]]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

function activityTime(value: string | undefined) {
  if (!value) return '';
  return isSameDay(value, Date.now())
    ? formatTime(value)
    : formatDayLabel(value, undefined, undefined, 'short');
}

function summary(agent: AgentProfile) {
  return agent.title || agent.instructions.split('\n')[0] || 'Ready when you are';
}

function Row({
  href,
  current,
  avatar,
  badge,
  name,
  time,
  preview,
  attention,
}: {
  href: string;
  current: boolean;
  avatar: string;
  badge?: ReactNode;
  attention?: string;
  name: string;
  time?: string;
  preview: string;
}) {
  return (
    <a
      href={href}
      className="agent-row"
      aria-current={current ? 'page' : undefined}
      onClick={(event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
        event.preventDefault();
        navigate(href);
      }}
    >
      <span className="agent-row-avatar">
        <img src={avatar} alt="" width={46} height={46} />
        {badge}
      </span>
      <span className="agent-row-text">
        <span className="agent-row-top">
          <span className="agent-row-name">
            <strong>{name}</strong>
            {attention && (
              <span className="agent-row-tag">
                <LineIcon name="alert" size={11} strokeWidth={2.4} />
                {attention}
              </span>
            )}
          </span>
          {time && <time>{time}</time>}
        </span>
        <span className="agent-row-preview">{preview}</span>
      </span>
    </a>
  );
}

function Working() {
  return (
    <span className="agent-row-badge" data-status="working">
      <i />
      <i />
      <i />
    </span>
  );
}

function AgentRow({
  agent,
  current,
  attention,
  unread,
}: {
  agent: AgentProfile;
  current: boolean;
  attention: string | undefined;
  unread: number;
}) {
  const { queue } = useAgentQueue(agent.id);
  const running = queue.find((item) => item.status === 'running');
  const waiting = queue.length - (running ? 1 : 0);
  return (
    <Row
      href={agentPath(agent)}
      current={current}
      avatar={botImage(agent.avatar.species, 46)}
      badge={
        running ? (
          <Working />
        ) : attention ? (
          <span className="agent-row-badge" data-status="waiting">
            <LineIcon name="alert" size={12} strokeWidth={2.6} />
          </span>
        ) : agent.latest?.failed ? (
          <span className="agent-row-badge" data-status="failed" aria-label="Last run failed">
            <LineIcon name="x" size={11} strokeWidth={2.6} />
          </span>
        ) : unread ? (
          <span className="agent-row-badge" data-status="unread">
            {unread > 99 ? '99+' : unread}
          </span>
        ) : undefined
      }
      name={agent.name}
      time={activityTime(running?.createdAt ?? queue[0]?.createdAt ?? agent.latest?.at)}
      attention={attention}
      preview={
        running
          ? `Working on: ${running.text}`
          : waiting
            ? `${waiting} waiting`
            : agent.latest
              ? plain(agent.latest.text)
              : summary(agent)
      }
    />
  );
}

function RoomRow({
  room,
  agents,
  current,
  attention,
}: {
  room: AgentChannel;
  agents: AgentProfile[];
  current: boolean;
  attention: string | undefined;
}) {
  const { tasks } = useRoomTasks(room.id);
  const lead = agents.find((agent) => agent.id === (room.leadAgentId ?? room.memberAgentIds[0]));
  const latest = tasks.reduce<ChannelTask | undefined>(
    (last, task) =>
      !last || (task.finishedAt ?? task.createdAt) > (last.finishedAt ?? last.createdAt)
        ? task
        : last,
    undefined,
  );
  const working = tasks.some((task) => activeTaskStatuses.includes(task.status));
  const runner = agents.find((agent) =>
    tasks.some((task) => task.status === 'running' && task.assigneeAgentId === agent.id),
  )?.name;
  const speaker = latest?.resultText
    ? agents.find((agent) => agent.id === latest.assigneeAgentId)?.name
    : undefined;
  return (
    <Row
      href={roomPath(room)}
      current={current}
      avatar={botImage(lead?.avatar.species, 46)}
      badge={
        working ? (
          <Working />
        ) : room.memberAgentIds.length > 1 ? (
          <span className="agent-row-badge agent-row-more">+{room.memberAgentIds.length - 1}</span>
        ) : undefined
      }
      name={room.name}
      time={activityTime(latest ? (latest.finishedAt ?? latest.createdAt) : undefined)}
      attention={attention}
      preview={
        runner
          ? `${runner} is working`
          : latest
            ? speaker
              ? `${speaker}: ${plain(latest.resultText!)}`
              : latest.task
            : room.title || `${room.memberAgentIds.length} agents`
      }
    />
  );
}

export const AgentList = memo(function AgentList({
  path,
  agents,
  rooms,
  preview,
  updatedAt,
  presence,
  unread,
  attention,
  onNewAgent,
  onNewRoom,
}: {
  path: string;
  agents: AgentProfile[];
  rooms: AgentChannel[];
  preview: string;
  updatedAt?: string;
  presence?: AgentPresence;
  unread: number;
  attention: AttentionItem[];
  onNewAgent(): void;
  onNewRoom(): void;
}) {
  const [tab, setTab] = useState<'all' | 'unread'>('all');
  const [menu, setMenu] = useState(false);
  const sort = useDevicePreference('chatSort');
  const status = presence ?? (unread ? 'unread' : undefined);
  const main = agents.find((agent) => agent.isDefault);
  const others = agents.filter((agent) => !agent.isDefault && !agent.archivedAt);
  useAgentSeen();
  const othersUnread = new Map(
    others.map((agent) => [agent.id, agentUnread(agent.id, agent.latest?.replies)]),
  );
  const totalUnread = unread + [...othersUnread.values()].reduce((sum, count) => sum + count, 0);
  const unreadOnly = tab === 'unread';
  const mainListed = !unreadOnly || unread > 0 || Boolean(attentionFor(attention, { agent: main }));
  const waiting = (target: Parameters<typeof attentionFor>[1]) =>
    Boolean(attentionFor(attention, target));
  const listedOthers = unreadOnly
    ? others.filter((agent) => othersUnread.get(agent.id) || waiting({ agent }))
    : others;
  const listedRooms = unreadOnly ? rooms.filter((room) => waiting({ room })) : rooms;
  const chats: { agent?: AgentProfile; at: string }[] = [
    ...(mainListed ? [{ at: updatedAt ?? '' }] : []),
    ...listedOthers.map((agent) => ({ agent, at: agent.latest?.at ?? '' })),
  ];
  if (sort === 'recent') chats.sort((a, b) => (Date.parse(b.at) || 0) - (Date.parse(a.at) || 0));
  const empty = unreadOnly && !chats.length && !listedRooms.length;
  return (
    <aside className="agent-list" aria-label="Agents">
      <div className="agent-list-find">
        <button type="button" className="agent-list-search" onClick={() => openChatSearch()}>
          <LineIcon name="search" size={16} />
          <span>Search</span>
        </button>
        <span className="agent-list-filter" aria-hidden="true">
          <LineIcon name="funnel" size={16} />
        </span>
        <button
          type="button"
          className="agent-list-new"
          aria-label="New"
          aria-haspopup="menu"
          aria-expanded={menu}
          onClick={() => setMenu(!menu)}
        >
          <LineIcon name="plus" size={20} strokeWidth={2.2} />
        </button>
        {menu && (
          <div
            className="agent-list-menu"
            role="menu"
            onKeyDown={(event) => event.key === 'Escape' && setMenu(false)}
            onBlur={(event) =>
              !event.currentTarget.contains(event.relatedTarget as Node | null) && setMenu(false)
            }
          >
            <button
              type="button"
              role="menuitem"
              autoFocus
              onClick={() => {
                setMenu(false);
                onNewAgent();
              }}
            >
              <LineIcon name="bot" size={16} />
              New agent
            </button>
            <button
              type="button"
              role="menuitem"
              disabled={!agents.length}
              onClick={() => {
                setMenu(false);
                onNewRoom();
              }}
            >
              <LineIcon name="users" size={16} />
              New channel
            </button>
          </div>
        )}
      </div>
      <div className="agent-list-tabs">
        <div role="tablist" aria-label="Show agents">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'all'}
            onClick={() => setTab('all')}
          >
            All
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'unread'}
            onClick={() => setTab('unread')}
          >
            Unread
            {totalUnread > 0 && (
              <span className="agent-list-count">{totalUnread > 99 ? '99+' : totalUnread}</span>
            )}
          </button>
        </div>
        <button
          type="button"
          className="agent-list-tabs-edit"
          aria-label="Chat list settings"
          title="Chat list settings"
          onClick={() => navigate('/settings')}
        >
          <LineIcon name="sliders" size={16} />
        </button>
      </div>
      <div className="agent-list-rows">
        {listedRooms.map((room) => (
          <RoomRow
            key={room.id}
            room={room}
            agents={agents}
            current={path === roomPath(room)}
            attention={attentionFor(attention, { room })}
          />
        ))}
        {chats.map(({ agent }) =>
          agent ? (
            <AgentRow
              key={agent.id}
              agent={agent}
              current={path === agentPath(agent) || path === `${agentPath(agent)}/computer`}
              attention={attentionFor(attention, { agent })}
              unread={othersUnread.get(agent.id) ?? 0}
            />
          ) : (
            <Row
              key="main"
              href="/"
              current={path === '/'}
              avatar={botImage(main?.avatar.species, 46)}
              badge={
                status ? (
                  <span className="agent-row-badge" data-status={status}>
                    {status === 'working' ? (
                      <>
                        <i />
                        <i />
                        <i />
                      </>
                    ) : status === 'waiting' ? (
                      <LineIcon name="alert" size={12} strokeWidth={2.6} />
                    ) : unread > 99 ? (
                      '99+'
                    ) : (
                      unread
                    )}
                  </span>
                ) : undefined
              }
              name={main?.name ?? 'Mates'}
              attention={attentionFor(attention, { agent: main })}
              time={activityTime(updatedAt)}
              preview={preview}
            />
          ),
        )}
        {empty && <p className="agent-list-empty">No unread chats</p>}
      </div>
    </aside>
  );
});
