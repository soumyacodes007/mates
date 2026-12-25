import { Fragment, useEffect, useId, useRef, useState } from 'react';
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import { visit } from 'unist-util-visit';
import type { FileSearchHit, Message, Schedule, Task } from '../../shared/contracts';
import { usePageData } from '../hooks/use-page-data';
import { api, errorMessage, requestAccountVersion } from '../lib/api';
import { analyticsForCurrentSession } from '../lib/analytics';
import { desktopSettingsAvailable } from '../lib/desktop';
import {
  isEditingTarget,
  isPrimaryModifier,
  navigate,
  shortcutLabel,
  sidebarItems,
} from '../lib/navigation';
import { formatDayLabel, formatTime, useDateFormat } from '../lib/date-format';
import { useArtifactDrawer } from './artifact-context';
import { ownedArtifactUrl, type ImagePreview } from './attachment-images';
import { reuseFile } from './file-actions';
import { Button, Dialog, DialogContent, DialogTitle, SearchField, Skeleton } from './ui';
import { Search } from './icons';
import { LineIcon } from './line-icons';
import { taskLabels } from '../../shared/task-status';
import { agentPath, botImage, openChatMessage, roomPath, useAgents, useRooms } from '../lib/agents';

const markdown = unified().use(remarkParse);

type Filter = 'all' | 'messages' | 'agents' | 'channels' | 'files' | 'routines' | 'tasks';
const filters: { value: Filter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'messages', label: 'Messages' },
  { value: 'agents', label: 'Agents' },
  { value: 'channels', label: 'Channels' },
  { value: 'files', label: 'Files' },
  { value: 'routines', label: 'Routines' },
  { value: 'tasks', label: 'Tasks' },
];

function searchText(source: string) {
  const parts: string[] = [];
  visit(markdown.parse(source), (node) => {
    if (node.type === 'text' || node.type === 'inlineCode' || node.type === 'code')
      parts.push(node.value);
    else if (node.type === 'image' && node.alt) parts.push(node.alt);
  });
  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

function highlighted(text: string, query: string) {
  const terms = [...new Set(query.match(/[\p{L}\p{N}]+/gu) ?? [])]
    .filter((term) => term.toUpperCase() !== 'OR')
    .sort((a, b) => b.length - a.length);
  if (!terms.length) return text;
  return text
    .split(new RegExp(`(${terms.join('|')})`, 'giu'))
    .map((part, index) => (index % 2 ? <mark key={index}>{part}</mark> : part));
}

export function ChatTools({ files, tasks = [] }: { files: ImagePreview[]; tasks?: Task[] }) {
  const drawer = useArtifactDrawer();
  const openMainFile = (id: string) => {
    navigate('/');
    drawer.open(id);
  };
  const desktop = desktopSettingsAvailable();
  const mac = /Mac|iPhone|iPad/.test(navigator.platform);
  const dateFormat = useDateFormat();
  const input = useRef<HTMLInputElement>(null);
  const [mode, setMode] = useState<'find' | 'commands'>('find');
  const [filter, setFilter] = useState<Filter>('all');
  const [opened, setOpened] = useState(false);
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState<{
    query: string;
    items: Array<Message & { snippet?: string; agentId?: string | null }>;
    files: FileSearchHit[];
    error: string;
    loading: boolean;
  }>({ query: '', items: [], files: [], error: '', loading: false });
  const [attempt, setAttempt] = useState(0);
  const [selectedIndex, setSelectedIndex] = useState(-1);
  const list = useRef<HTMLDivElement>(null);
  const revealSelection = useRef(false);
  const id = useId();
  const trimmedQuery = query.trim();
  const currentSearch = search.query === trimmedQuery;
  const results = currentSearch ? search.items : [];
  const fileHits = currentSearch ? search.files : [];
  const error = currentSearch ? search.error : '';
  const loading =
    opened && mode === 'find' && Boolean(trimmedQuery) && (!currentSearch || search.loading);
  const active = useRef(0);
  const previousFocus = useRef<HTMLElement | null>(null);
  const pendingAction = useRef<(() => void) | null>(null);
  function open(mode: 'find' | 'commands', only: Filter = 'all') {
    previousFocus.current = document.activeElement as HTMLElement | null;
    pendingAction.current = null;
    setQuery('');
    setSelectedIndex(-1);
    setFilter(only);
    setMode(mode);
    setOpened(true);
  }
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (
        !isPrimaryModifier(event) ||
        event.altKey ||
        event.shiftKey ||
        event.isComposing ||
        event.keyCode === 229 ||
        event.repeat ||
        event.defaultPrevented ||
        isEditingTarget(event.target)
      )
        return;
      if (document.querySelector('[role="dialog"],dialog[open]')) return;
      if (
        event.key.toLowerCase() === 'k' ||
        (desktopSettingsAvailable() && event.key.toLowerCase() === 'f')
      ) {
        event.preventDefault();
        open(event.key.toLowerCase() === 'f' ? 'find' : 'commands');
      }
    };
    const search = (event: Event) =>
      open('find', (event as CustomEvent<Filter | undefined>).detail ?? 'all');
    window.addEventListener('keydown', key);
    window.addEventListener('nod:open-search', search);
    return () => {
      window.removeEventListener('keydown', key);
      window.removeEventListener('nod:open-search', search);
    };
  }, []);
  useEffect(() => {
    const version = ++active.current;
    if (!opened || mode !== 'find') return;
    if (!trimmedQuery && filter !== 'files') {
      setSearch({ query: '', items: [], files: [], error: '', loading: false });
      return;
    }
    const controller = new AbortController();
    setSearch({ query: trimmedQuery, items: [], files: [], error: '', loading: true });
    const timer = setTimeout(() => {
      const q = encodeURIComponent(trimmedQuery);
      void Promise.all([
        trimmedQuery
          ? api<Array<Message & { snippet?: string; agentId?: string | null }>>(
              `/api/messages/search?q=${q}`,
              { signal: controller.signal },
            )
          : [],
        api<FileSearchHit[]>(`/api/files/search?q=${q}`, { signal: controller.signal }),
      ])
        .then(([items, files]) => {
          if (!controller.signal.aborted && active.current === version)
            setSearch({ query: trimmedQuery, items, files, error: '', loading: false });
        })
        .catch((cause) => {
          if (!controller.signal.aborted && active.current === version)
            setSearch({
              query: trimmedQuery,
              items: [],
              files: [],
              error: errorMessage(cause),
              loading: false,
            });
        });
    }, 200);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [opened, mode, trimmedQuery, attempt, !trimmedQuery && filter === 'files']);
  const selectedFile = files.find(
    (file) => file.id === drawer.selectedId && !file.presentation && ownedArtifactUrl(file.url),
  );
  const commands = [
    ...(selectedFile
      ? [
          {
            id: 'reuse',
            label: 'Use selected file in message',
            action: (capture: ReturnType<typeof analyticsForCurrentSession>) =>
              reuseFile(selectedFile, 'commands', capture),
          },
        ]
      : []),
    ...sidebarItems.map((item) => ({
      id: item.path,
      label: `Open ${item.label}`,
      action: () => navigate(item.path),
    })),
    ...files.map((file) => ({
      id: file.id,
      label: `Preview ${file.name}`,
      action: () => openMainFile(file.id),
    })),
    ...tasks
      .filter((task) => task.messageId)
      .map((task) => ({
        id: task.id,
        label: `Go to ${task.title}`,
        action: () =>
          window.dispatchEvent(
            new CustomEvent('nod:focus-message', { detail: { messageId: task.messageId } }),
          ),
      })),
  ]
    .filter((item) => item.label.toLocaleLowerCase().includes(query.toLocaleLowerCase()))
    .slice(0, 30);
  const lowerQuery = trimmedQuery.toLocaleLowerCase();
  const { agents } = useAgents();
  const { rooms } = useRooms();
  const schedules = usePageData<Schedule[]>('/api/schedules').data;
  const focusMessage = (messageId: string) =>
    window.dispatchEvent(new CustomEvent('nod:focus-message', { detail: { messageId } }));
  const ownerOf = (agentId: string | null | undefined) =>
    agents.find((agent) => (agentId ? agent.id === agentId : agent.isDefault));
  const openIn = (agentId: string | null | undefined, messageId: string) =>
    openChatMessage(messageId, ownerOf(agentId));
  const matchingFiles = [
    ...fileHits,
    ...files
      .filter(
        (file) =>
          file.name.toLocaleLowerCase().includes(lowerQuery) &&
          !fileHits.some((hit) => hit.id === file.id),
      )
      .map((file) => ({ ...file, messageId: '', agentId: null, createdAt: '' })),
  ];
  const found = [
    ...(trimmedQuery && (filter === 'all' || filter === 'agents')
      ? agents
          .filter((agent) =>
            `${agent.name} ${agent.title}`.toLocaleLowerCase().includes(lowerQuery),
          )
          .slice(0, 8)
          .map((agent) => ({
            id: `agent-${agent.id}`,
            group: 'Agents',
            item: {
              title: agent.name,
              sub: agent.title || (agent.isDefault ? 'Your main agent' : 'Agent'),
              bot: agent.avatar.species ?? 'orbkin',
            },
            action: () => navigate(agentPath(agent)),
          }))
      : []),
    ...(trimmedQuery && (filter === 'all' || filter === 'channels')
      ? rooms
          .filter((room) => `${room.name} ${room.title}`.toLocaleLowerCase().includes(lowerQuery))
          .slice(0, 8)
          .map((room) => ({
            id: `room-${room.id}`,
            group: 'Channels',
            item: {
              title: room.name,
              sub: `Channel · ${room.memberAgentIds.length} agents`,
              bot: false as const,
            },
            action: () => navigate(roomPath(room)),
          }))
      : []),
    ...(filter === 'all' || filter === 'messages'
      ? results.map((message) => ({
          id: message.id,
          group: 'Messages',
          message,
          action: () => openIn(message.agentId, message.id),
        }))
      : []),
    ...(filter === 'files' || (trimmedQuery && filter === 'all')
      ? matchingFiles.slice(0, filter === 'files' ? 20 : 8).map((file) => ({
          id: `file-${file.id}`,
          group: 'Files',
          file,
          action: () =>
            files.some((item) => item.id === file.id)
              ? openMainFile(file.id)
              : openIn(file.agentId, file.messageId),
        }))
      : []),
    ...(trimmedQuery && (filter === 'all' || filter === 'routines')
      ? (schedules ?? [])
          .filter((schedule) => schedule.title.toLocaleLowerCase().includes(lowerQuery))
          .slice(0, 8)
          .map((schedule) => ({
            id: `routine-${schedule.id}`,
            group: 'Routines',
            item: {
              title: schedule.title,
              sub: schedule.enabled ? 'Routine' : 'Routine · Paused',
              bot: false,
            },
            action: () => navigate('/tasks'),
          }))
      : []),
    ...(trimmedQuery && (filter === 'all' || filter === 'tasks')
      ? tasks
          .filter((task) => task.title.toLocaleLowerCase().includes(lowerQuery))
          .slice(0, 8)
          .map((task) => ({
            id: `task-${task.id}`,
            group: 'Tasks',
            task,
            action: () => (task.messageId ? focusMessage(task.messageId) : navigate('/tasks')),
          }))
      : []),
  ];
  const entries = mode === 'find' ? found : commands;
  const selected = selectedIndex >= 0 && selectedIndex < entries.length ? selectedIndex : -1;
  const optionId = (index: number) => `${id}-option-${index}`;
  useEffect(() => {
    if (!revealSelection.current || selected < 0) return;
    const item = document.getElementById(optionId(selected));
    const container = list.current;
    if (!item || !container) return;
    const bounds = container.getBoundingClientRect();
    const target = item.getBoundingClientRect();
    if (target.top < bounds.top) container.scrollTop -= bounds.top - target.top;
    else if (target.bottom > bounds.bottom) container.scrollTop += target.bottom - bounds.bottom;
  }, [selected, query, entries.length]);
  function choose(index: number) {
    const entry = entries[index];
    if (!entry) return;
    const account = requestAccountVersion();
    const capture = analyticsForCurrentSession();
    pendingAction.current = () => {
      if (account === requestAccountVersion()) entry.action(capture);
    };
    setOpened(false);
  }
  function changeQuery(value: string) {
    setQuery(value);
    setSelectedIndex(-1);
    if (list.current) list.current.scrollTop = 0;
  }
  return (
    <>
      <span className="chat-tools">
        <Button
          variant="ghost"
          size="icon"
          aria-label="Search chat"
          title="Search chat"
          shortcut={desktop ? shortcutLabel('f', mac) : undefined}
          aria-keyshortcuts={desktop ? `${mac ? 'Meta' : 'Control'}+F` : undefined}
          onClick={() => open('find')}
        >
          <Search size={16} />
        </Button>
      </span>
      <Dialog open={opened} onOpenChange={setOpened}>
        <DialogContent
          className="chat-search-dialog"
          aria-describedby={undefined}
          data-analytics-private
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            input.current?.focus();
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            const action = pendingAction.current;
            pendingAction.current = null;
            if (action) action();
            else if (previousFocus.current?.isConnected)
              previousFocus.current.focus({ preventScroll: true });
          }}
        >
          <DialogTitle>{mode === 'find' ? 'Search chat' : 'Commands'}</DialogTitle>
          <SearchField
            inputRef={input}
            role="combobox"
            aria-label={mode === 'find' ? 'Search messages' : 'Search commands'}
            aria-autocomplete="list"
            aria-expanded={entries.length > 0}
            aria-controls={`${id}-results`}
            aria-activedescendant={selected >= 0 ? optionId(selected) : undefined}
            aria-describedby={`${id}-keys`}
            autoComplete="off"
            spellCheck={false}
            placeholder={mode === 'find' ? 'Search messages' : 'Go to a page, file, or task'}
            value={query}
            onClear={() => {
              changeQuery('');
              input.current?.focus();
            }}
            maxLength={200}
            onChange={(event) => changeQuery(event.target.value)}
            onKeyDown={(event) => {
              if (
                event.nativeEvent.isComposing ||
                event.nativeEvent.keyCode === 229 ||
                event.altKey ||
                event.ctrlKey ||
                event.metaKey
              )
                return;
              if (event.key === 'Tab' && mode === 'find') {
                event.preventDefault();
                const index = filters.findIndex((item) => item.value === filter);
                setFilter(
                  filters[(index + (event.shiftKey ? filters.length - 1 : 1)) % filters.length]!
                    .value,
                );
                setSelectedIndex(-1);
              } else if (event.key === 'Enter') {
                event.preventDefault();
                choose(selected < 0 ? 0 : selected);
              } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                event.preventDefault();
                if (!entries.length) return;
                revealSelection.current = true;
                setSelectedIndex(
                  event.key === 'ArrowDown'
                    ? (selected + 1) % entries.length
                    : selected < 0
                      ? entries.length - 1
                      : (selected - 1 + entries.length) % entries.length,
                );
              }
            }}
          />
          {mode === 'find' && (
            <div className="chat-search-filters" role="tablist" aria-label="Filter results">
              {filters.map((item) => (
                <button
                  key={item.value}
                  type="button"
                  role="tab"
                  aria-selected={filter === item.value}
                  tabIndex={-1}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => {
                    setFilter(item.value);
                    setSelectedIndex(-1);
                  }}
                >
                  {item.label}
                </button>
              ))}
            </div>
          )}
          <div ref={list} className="chat-tool-results" aria-busy={loading}>
            <div
              id={`${id}-results`}
              role="listbox"
              aria-label={mode === 'find' ? 'Search results' : 'Commands'}
            >
              {entries.map((entry, index) => {
                const message = 'message' in entry ? entry.message : undefined;
                const file = 'file' in entry ? entry.file : undefined;
                const task = 'task' in entry ? entry.task : undefined;
                const item = 'item' in entry ? entry.item : undefined;
                const group = 'group' in entry ? entry.group : undefined;
                const previous = entries[index - 1];
                const heading =
                  group && (!previous || !('group' in previous) || previous.group !== group);
                let snippet = '';
                if (message) {
                  const text = searchText(message.audioCaption ?? message.text);
                  const match = text.toLocaleLowerCase().indexOf(lowerQuery);
                  const start = Math.max(0, match - 24);
                  snippet =
                    match < 0 && message.snippet
                      ? searchText(message.snippet)
                      : text
                        ? `${start > 0 ? '…' : ''}${text.slice(start, start + 160)}`
                        : message.attachments.map((item) => item.name).join(', ') ||
                          'Audio message';
                }
                return (
                  <Fragment key={entry.id}>
                    {heading && (
                      <div className="chat-search-group" role="presentation">
                        {group}
                      </div>
                    )}
                    <button
                      id={optionId(index)}
                      type="button"
                      role="option"
                      aria-selected={selected === index}
                      tabIndex={-1}
                      onPointerMove={(event) => {
                        if (event.pointerType === 'mouse') {
                          revealSelection.current = false;
                          setSelectedIndex(index);
                        }
                      }}
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => choose(index)}
                    >
                      {item ? (
                        <>
                          <span className="chat-search-mark" aria-hidden="true">
                            {item.bot ? (
                              <img
                                src={botImage(item.bot === true ? undefined : item.bot, 24)}
                                alt=""
                                width={24}
                                height={24}
                              />
                            ) : (
                              <LineIcon name={group === 'Channels' ? 'hash' : 'repeat'} size={18} />
                            )}
                          </span>
                          <span className="chat-search-text">
                            <span className="chat-search-title">
                              {highlighted(item.title, trimmedQuery)}
                            </span>
                            <span className="chat-search-sub">{item.sub}</span>
                          </span>
                        </>
                      ) : message || file || task ? (
                        <>
                          <span className="chat-search-mark" aria-hidden="true">
                            {message ? (
                              <img
                                src={botImage(ownerOf(message.agentId)?.avatar.species, 24)}
                                alt=""
                                width={24}
                                height={24}
                              />
                            ) : (
                              <LineIcon name={file ? 'filetext' : 'check'} size={18} />
                            )}
                          </span>
                          <span className="chat-search-text">
                            <span className="chat-search-title">
                              {highlighted(
                                message ? snippet : (file?.name ?? task!.title),
                                trimmedQuery,
                              )}
                            </span>
                            <span className="chat-search-sub">
                              {message ? (
                                <>
                                  {message.role === 'user'
                                    ? 'You'
                                    : (ownerOf(message.agentId)?.name ?? 'Mates')}{' '}
                                  ·{' '}
                                  <time dateTime={message.createdAt}>
                                    {formatDayLabel(
                                      message.createdAt,
                                      dateFormat,
                                      undefined,
                                      'short',
                                    )}
                                    , {formatTime(message.createdAt, dateFormat)}
                                  </time>
                                </>
                              ) : file ? (
                                file.createdAt ? (
                                  <>
                                    {ownerOf(file.agentId)?.name ?? 'Mates'} ·{' '}
                                    <time dateTime={file.createdAt}>
                                      {formatDayLabel(
                                        file.createdAt,
                                        dateFormat,
                                        undefined,
                                        'short',
                                      )}
                                    </time>
                                  </>
                                ) : (
                                  'File'
                                )
                              ) : (
                                taskLabels[task!.status]
                              )}
                            </span>
                          </span>
                        </>
                      ) : 'label' in entry ? (
                        entry.label
                      ) : null}
                    </button>
                  </Fragment>
                );
              })}
            </div>
            {loading && !entries.length ? (
              <div className="chat-search-loading" role="status" aria-label="Searching messages">
                {[0, 1, 2].map((item) => (
                  <div className="chat-search-skeleton" key={item} aria-hidden="true">
                    <Skeleton style={{ width: '28%' }} />
                    <Skeleton style={{ width: '92%' }} />
                    <Skeleton style={{ width: '68%' }} />
                  </div>
                ))}
              </div>
            ) : error ? (
              <div className="chat-search-state">
                <p role="alert">{error}</p>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setAttempt((value) => value + 1)}
                >
                  Try again
                </Button>
              </div>
            ) : !entries.length ? (
              <div className="chat-search-state" role={trimmedQuery ? 'status' : undefined}>
                {mode === 'commands' ? (
                  <p>No commands found.</p>
                ) : trimmedQuery ? (
                  <>
                    <strong>No matches</strong>
                    <p>Try another word or phrase.</p>
                  </>
                ) : (
                  <p>Search by word, name, or phrase.</p>
                )}
              </div>
            ) : null}
          </div>
          <footer className="chat-search-help">
            <span className="sr-only" role="status">
              {loading
                ? 'Searching…'
                : error
                  ? ''
                  : entries.length
                    ? `${entries.length} ${entries.length === 1 ? 'result' : 'results'}`
                    : ''}
            </span>
            <span className="chat-search-keys" aria-hidden="true">
              <span>
                <kbd>↑↓</kbd> Navigate
              </span>
              <span>
                <kbd>↵</kbd> Open
              </span>
              {mode === 'find' && (
                <span>
                  <kbd>Tab</kbd> Filter
                </span>
              )}
              <span>
                <kbd>Esc</kbd> Close
              </span>
            </span>
          </footer>
          <span id={`${id}-keys`} className="sr-only">
            Use up and down arrows to choose a result, Enter to open, Tab to filter, and Escape to
            close.
          </span>
        </DialogContent>
      </Dialog>
    </>
  );
}
