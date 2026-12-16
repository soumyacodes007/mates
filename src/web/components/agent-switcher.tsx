import { useState, type FocusEvent } from 'react';
import { LineIcon } from './line-icons';
import { navigate } from '../lib/navigation';
import { errorMessage } from '../lib/api';
import {
  agentPath,
  botImage,
  newAgentChat,
  roomPath,
  type AgentChannel,
  type AgentProfile,
} from '../lib/agents';

export function AgentSwitcher({
  path,
  agents,
  rooms,
  current,
}: {
  path: string;
  agents: AgentProfile[];
  rooms: AgentChannel[];
  current?: AgentProfile;
}) {
  const [open, setOpen] = useState<'switch' | 'new' | null>(null);
  const [error, setError] = useState('');
  const go = (to: string) => {
    setOpen(null);
    navigate(to);
  };
  const close = (event: FocusEvent<HTMLDivElement>) =>
    !event.currentTarget.contains(event.relatedTarget as Node | null) && setOpen(null);
  const chatAgent = current && !current.isDefault ? current : undefined;
  const lead = (room: AgentChannel) =>
    agents.find((agent) => agent.id === (room.leadAgentId ?? room.memberAgentIds[0]));
  return (
    <span className="agent-switcher">
      <button
        type="button"
        className="topbar-button"
        aria-label={chatAgent ? 'New' : 'New agent'}
        title={chatAgent ? 'New' : 'New agent'}
        aria-haspopup={chatAgent ? 'menu' : undefined}
        aria-expanded={chatAgent ? open === 'new' : undefined}
        onClick={() => (chatAgent ? setOpen(open === 'new' ? null : 'new') : go('/agents/new'))}
      >
        <LineIcon name="plus" size={16} />
      </button>
      <button
        type="button"
        className="topbar-button"
        aria-label="All agents and channels"
        aria-haspopup="menu"
        aria-expanded={open === 'switch'}
        onClick={() => setOpen(open === 'switch' ? null : 'switch')}
      >
        <LineIcon name="chev" size={16} />
      </button>
      {error && (
        <span className="agent-switcher-error" role="alert">
          {error}
        </span>
      )}
      {open === 'new' && chatAgent && (
        <div
          className="agent-list-menu agent-switcher-menu"
          role="menu"
          onKeyDown={(event) => event.key === 'Escape' && setOpen(null)}
          onBlur={close}
        >
          <button
            type="button"
            role="menuitem"
            autoFocus
            onClick={async () => {
              setOpen(null);
              setError('');
              try {
                await newAgentChat(chatAgent.id);
              } catch (cause) {
                setError(errorMessage(cause));
              }
            }}
          >
            <LineIcon name="chat" size={16} />
            New chat with {chatAgent.name}
          </button>
          <button type="button" role="menuitem" onClick={() => go('/agents/new')}>
            <LineIcon name="bot" size={16} />
            New agent
          </button>
        </div>
      )}
      {open === 'switch' && (
        <div
          className="agent-list-menu agent-switcher-menu"
          role="menu"
          onKeyDown={(event) => event.key === 'Escape' && setOpen(null)}
          onBlur={close}
        >
          {agents.map((agent, index) => (
            <button
              key={agent.id}
              type="button"
              role="menuitem"
              autoFocus={index === 0}
              aria-current={path === agentPath(agent) ? 'page' : undefined}
              onClick={() => go(agentPath(agent))}
            >
              <img src={botImage(agent.avatar.species, 18)} alt="" width={18} height={18} />
              {agent.name}
            </button>
          ))}
          {rooms.length > 0 && <span className="agent-switcher-label">Channels</span>}
          {rooms.map((room) => (
            <button
              key={room.id}
              type="button"
              role="menuitem"
              aria-current={path === roomPath(room) ? 'page' : undefined}
              onClick={() => go(roomPath(room))}
            >
              <img src={botImage(lead(room)?.avatar.species, 18)} alt="" width={18} height={18} />
              {room.name}
            </button>
          ))}
        </div>
      )}
    </span>
  );
}
