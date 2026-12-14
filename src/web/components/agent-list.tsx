import { memo, useState } from 'react';
import { LineIcon } from './line-icons';
import { formatDayLabel, formatTime, isSameDay } from '../lib/date-format';

export type AgentPresence = 'working' | 'waiting';

export function openChatSearch() {
  window.dispatchEvent(new CustomEvent('nod:open-search'));
}

function activityTime(value: string | undefined) {
  if (!value) return '';
  return isSameDay(value, Date.now()) ? formatTime(value) : formatDayLabel(value);
}

export const AgentList = memo(function AgentList({
  preview,
  updatedAt,
  presence,
  unread,
  onNewChat,
}: {
  preview: string;
  updatedAt?: string;
  presence?: AgentPresence;
  unread: number;
  onNewChat?(): void;
}) {
  const [tab, setTab] = useState<'all' | 'unread'>('all');
  const status = presence ?? (unread ? 'unread' : undefined);
  const listed = tab === 'all' || unread > 0;
  return (
    <aside className="agent-list" aria-label="Agents">
      <div className="agent-list-find">
        <button type="button" className="agent-list-search" onClick={openChatSearch}>
          <LineIcon name="search" size={16} />
          <span>Search</span>
        </button>
        <span className="agent-list-filter" aria-hidden="true">
          <LineIcon name="funnel" size={16} />
        </span>
        {onNewChat && (
          <button
            type="button"
            className="agent-list-new"
            aria-label="New chat"
            onClick={onNewChat}
          >
            <LineIcon name="plus" size={20} strokeWidth={2.2} />
          </button>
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
            {unread > 0 && <span className="agent-list-count">{unread > 99 ? '99+' : unread}</span>}
          </button>
        </div>
        <span className="agent-list-tabs-edit" aria-hidden="true">
          <LineIcon name="sliders" size={16} />
        </span>
      </div>
      <div className="agent-list-rows">
        {listed ? (
          <a href="/" className="agent-row" aria-current="page">
            <span className="agent-row-avatar">
              <img src="/bots/orbkin-46.png" alt="" width={46} height={46} />
              {status && (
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
              )}
            </span>
            <span className="agent-row-text">
              <span className="agent-row-top">
                <strong>Nod</strong>
                <time>{activityTime(updatedAt)}</time>
              </span>
              <span className="agent-row-preview">{preview}</span>
            </span>
          </a>
        ) : (
          <p className="agent-list-empty">No unread chats</p>
        )}
      </div>
    </aside>
  );
});
