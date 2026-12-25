import { useEffect, useState } from 'react';
import { Button, Dialog, DialogBody, DialogOverlay, DialogTitle, Notice } from '../components/ui';
import { LineIcon } from '../components/line-icons';
import { errorMessage } from '../lib/api';
import { MessageText } from '../components/message';
import { useFollowScroll } from '../hooks/use-follow-scroll';
import { useSavedField } from '../hooks/use-saved-field';
import { formatTime } from '../lib/date-format';
import { navigate } from '../lib/navigation';
import type { Message } from '../../shared/contracts';
import {
  activeTaskStatuses,
  answerIn,
  botImage,
  cancelRoomTask,
  createRoom,
  dismissRoomTask,
  memoryPath,
  postToRoom,
  reassignRoomTask,
  updateRoom,
  useRoomTasks,
  useScopedMessages,
  useScopedMemory,
  type AgentChannel,
  type AgentProfile,
  type ChannelTask,
} from '../lib/agents';
import { MessageBox, ScopedMessage, sendScopedCode } from './agent-pages';
import {
  MemoryList,
  Section,
  Subpage,
  setPanelPage,
  usePanelPage,
} from '../components/agent-panel';

function StoppedTask({
  room,
  task,
  members,
  agent,
  onChanged,
}: {
  room: AgentChannel;
  task: ChannelTask;
  members: AgentProfile[];
  agent?: AgentProfile;
  onChanged(): Promise<unknown>;
}) {
  const [choosing, setChoosing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const act = async (work: () => Promise<void>, failed: string) => {
    setBusy(true);
    setError('');
    try {
      await work();
      await onChanged();
    } catch (cause) {
      setError(`${failed}: ${errorMessage(cause)}`);
    } finally {
      setBusy(false);
    }
  };
  const name = agent?.name ?? 'a removed agent';
  return (
    <>
      <div className="preview-stopped" role="status">
        <span>
          <span>
            {task.status === 'failed'
              ? `Task for ${name} didn’t finish`
              : `Stopped task for ${name}`}
          </span>
          <small>
            {task.task.split('\n')[0]} · {task.status === 'failed' ? 'It failed' : 'It was stopped'}
          </small>
        </span>
        <span>
          <Button
            variant="secondary"
            size="sm"
            disabled={busy}
            aria-expanded={choosing}
            onClick={() => setChoosing(!choosing)}
          >
            Reassign
          </Button>
          <Button
            variant="ghost"
            size="sm"
            disabled={busy}
            onClick={() =>
              void act(() => dismissRoomTask(room.id, task.id), 'The task couldn’t be cancelled')
            }
          >
            Cancel task
          </Button>
        </span>
      </div>
      {choosing && (
        <div className="agent-room-reassign" role="group" aria-label="Reassign to">
          {members.map((member) => (
            <button
              key={member.id}
              type="button"
              className="preview-member agent-room-candidate"
              disabled={busy}
              onClick={() =>
                void act(
                  () => reassignRoomTask(room.id, task.id, member.id),
                  'The task couldn’t be reassigned',
                )
              }
            >
              <Face agent={member} size={20} />
              <span>{member.name}</span>
            </button>
          ))}
        </div>
      )}
      {error && <Notice>{error}</Notice>}
    </>
  );
}

const handoffVerb: Record<ChannelTask['kind'], string> = {
  root: 'Assigned to',
  assign: 'Assigned to',
  transfer: 'Handed to',
  reply: 'Asked',
};

function Face({ agent, size }: { agent?: AgentProfile; size: number }) {
  return (
    <img
      className="preview-bot"
      src={botImage(agent?.avatar.species, size)}
      alt=""
      width={size}
      height={size}
    />
  );
}

type Entry =
  | { kind: 'owner'; id: string; text: string }
  | { kind: 'marker'; id: string; verb: string; agentId: string; at: string }
  | { kind: 'result'; id: string; agentId: string; text: string }
  | { kind: 'stopped'; id: string; agentId: string; status: ChannelTask['status'] }
  | { kind: 'message'; id: string; message: Message };

function timeline(tasks: ChannelTask[], exchanges: Message[]) {
  const entries: (Entry & { at: string })[] = exchanges.map((message) =>
    message.role === 'user'
      ? { kind: 'owner', id: message.id, text: message.text, at: message.createdAt }
      : { kind: 'message', id: message.id, message, at: message.createdAt },
  );
  let lastOwner: { text: string; at: number } | undefined;
  for (const task of [...tasks].sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
    const at = Date.parse(task.createdAt);
    if (task.kind === 'root') {
      if (!lastOwner || lastOwner.text !== task.task || at - lastOwner.at > 5_000)
        entries.push({
          kind: 'owner',
          id: `owner-${task.id}`,
          text: task.task,
          at: task.createdAt,
        });
      lastOwner = { text: task.task, at };
    }
    if (task.kind === 'root' || task.kind === 'transfer')
      entries.push({
        kind: 'marker',
        id: `marker-${task.id}`,
        verb: handoffVerb[task.kind],
        agentId: task.assigneeAgentId,
        at: task.createdAt,
      });
    const finished = task.finishedAt ?? task.createdAt;
    if (task.resultText)
      entries.push({
        kind: 'result',
        id: `result-${task.id}`,
        agentId: task.assigneeAgentId,
        text: task.resultText,
        at: finished,
      });
    else if (task.status === 'failed' || task.status === 'cancelled')
      entries.push({
        kind: 'stopped',
        id: `stopped-${task.id}`,
        agentId: task.assigneeAgentId,
        status: task.status,
        at: finished,
      });
  }
  return entries.sort((a, b) => a.at.localeCompare(b.at));
}

export function RoomPage({ room, agents }: { room: AgentChannel; agents: AgentProfile[] }) {
  const { tasks, loaded, error: tasksError, refresh: refreshTasks } = useRoomTasks(room.id);
  const [error, setError] = useState('');
  const byId = (id: string | null) => agents.find((agent) => agent.id === id);
  const members = room.memberAgentIds.flatMap((id) => byId(id) ?? []);
  const active = tasks.filter((task) => activeTaskStatuses.includes(task.status));
  const target = { channelId: room.id };
  const {
    messages,
    codes,
    questionId,
    error: historyError,
    refresh: refreshMessages,
  } = useScopedMessages(target, active.length > 0);
  const refresh = () => Promise.all([refreshTasks(), refreshMessages()]);
  const codeKinds = new Map(codes.map((request) => [request.turnId, request.kind]));
  const answered = new Set(messages.map((message) => message.replyToMessageId));
  const entries = timeline(
    tasks,
    messages.filter((message, index) =>
      message.role === 'user'
        ? message.turnId
        : message.id === questionId ||
          message.approval ||
          message.answerChoices ||
          answered.has(message.id) ||
          (codeKinds.has(message.turnId ?? '') &&
            !messages.slice(index + 1).some((later) => later.turnId === message.turnId)),
    ),
  );
  const waiting =
    Boolean(questionId) ||
    codes.length > 0 ||
    messages.some(
      (message) => message.approval?.state === 'pending' || message.answerChoicesPending,
    );
  const working = [...new Set(active.map((task) => task.assigneeAgentId))].flatMap(
    (id) => byId(id) ?? [],
  );
  const activeRoots = active.filter((task) => task.kind === 'root');
  const stopped = tasks
    .filter(
      (task) =>
        (task.status === 'failed' || task.status === 'cancelled') &&
        !task.dismissedAt &&
        task.kind !== 'reply' &&
        !tasks.some((other) => other.kind === 'root' && other.createdAt > task.createdAt),
    )
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  const { scroller, follow } = useFollowScroll(entries.length > 0);
  const loadError = historyError || tasksError;
  return (
    <div className="agent-page">
      <div className="agent-page-body" ref={scroller}>
        {entries.length ? (
          <div className="agent-page-thread">
            {entries.map((entry) => {
              if (entry.kind === 'owner')
                return (
                  <div key={entry.id} className="preview-user">
                    <div className="preview-bubble is-sent">{entry.text}</div>
                  </div>
                );
              if (entry.kind === 'message')
                return (
                  <div key={entry.id} className="chat-page agent-messages">
                    <div className="messages">
                      <ScopedMessage
                        target={target}
                        message={entry.message}
                        codeRequest={codeKinds.get(entry.message.turnId ?? '')}
                        refresh={refresh}
                      />
                    </div>
                  </div>
                );
              const agent = byId(entry.agentId);
              const name = agent?.name ?? 'A removed agent';
              if (entry.kind === 'marker')
                return (
                  <div key={entry.id} className="preview-marker">
                    <span>{entry.verb}</span>
                    <span className="preview-marker-agent">
                      <Face agent={agent} size={16} />
                      {name}
                    </span>
                    <time>{formatTime(entry.at)}</time>
                  </div>
                );
              if (entry.kind === 'stopped')
                return (
                  <div key={entry.id} className="preview-marker">
                    <span className="preview-marker-agent">
                      <Face agent={agent} size={16} />
                      {name}
                    </span>
                    <span>{entry.status === 'failed' ? 'couldn’t finish' : 'was stopped'}</span>
                  </div>
                );
              return (
                <div key={entry.id} className="preview-author">
                  <span className="preview-author-avatar">
                    <Face agent={agent} size={32} />
                  </span>
                  <span className="preview-author-name">
                    {name}
                    {entry.agentId === room.leadAgentId && (
                      <span className="preview-lead">Channel lead</span>
                    )}
                  </span>
                  <div className="preview-bubble">
                    <MessageText text={entry.text} />
                  </div>
                </div>
              );
            })}
          </div>
        ) : loadError && !loaded ? (
          <div className="initial-loading">
            <Notice>{`This channel couldn’t be loaded: ${loadError}`}</Notice>
            <Button variant="outline" onClick={() => void refresh()}>
              Try again
            </Button>
          </div>
        ) : (
          loaded && (
            <div className="welcome">
              <span className="agent-page-faces">
                {members.slice(0, 4).map((agent) => (
                  <Face key={agent.id} agent={agent} size={46} />
                ))}
              </span>
              <h2>{room.name}</h2>
              <p>{members.map((agent) => agent.name).join(', ') || 'No agents yet'}</p>
            </div>
          )
        )}
      </div>
      <MessageBox
        name={room.name}
        draftKey={`room:${room.id}`}
        arrived={(id) => messages.some((message) => message.id === id)}
        onSend={async (text, _attachments, messageId) => {
          follow();
          if (!(await sendScopedCode(target, codes, text))) {
            if (questionId) await answerIn(target, questionId, text, messageId);
            else await postToRoom(room.id, text, messageId);
          }
          await refresh();
        }}
        above={
          <>
            {(error || (loaded && loadError)) && <Notice>{error || loadError}</Notice>}
            {questionId && (
              <div className="preview-activity agent-room-activity">
                <span>Your next message answers the question above.</span>
              </div>
            )}
            {stopped && !active.length && (
              <StoppedTask
                room={room}
                task={stopped}
                members={members}
                agent={byId(stopped.assigneeAgentId)}
                onChanged={refresh}
              />
            )}
            {working.length > 0 && (
              <div className="preview-activity agent-room-activity">
                <Face agent={working[0]} size={18} />
                <span>
                  <b>{working.map((agent) => agent.name).join(', ')}</b>{' '}
                  {working.length > 1
                    ? 'are working'
                    : waiting
                      ? 'is waiting for you'
                      : 'is working'}
                </span>
                {activeRoots.length > 0 && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={async () => {
                      setError('');
                      try {
                        for (const task of activeRoots) await cancelRoomTask(room.id, task.id);
                      } catch (cause) {
                        setError(`The work couldn’t be stopped: ${errorMessage(cause)}`);
                      }
                      await refresh();
                    }}
                  >
                    Stop
                  </Button>
                )}
              </div>
            )}
          </>
        }
      />
    </div>
  );
}

function AgentPicker({
  agents,
  picked,
  onToggle,
}: {
  agents: AgentProfile[];
  picked: string[];
  onToggle(id: string, on: boolean): void;
}) {
  const [query, setQuery] = useState('');
  return (
    <fieldset className="preview-dialog-agents">
      <legend>Add agents</legend>
      <label className="preview-dialog-search">
        <LineIcon name="search" size={16} strokeWidth={2} />
        <input
          placeholder="Search agents"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </label>
      <ul>
        {agents
          .filter((agent) => agent.name.toLowerCase().includes(query.trim().toLowerCase()))
          .map((agent) => (
            <li key={agent.id}>
              <label>
                <Face agent={agent} size={24} />
                <span>{agent.name}</span>
                <input
                  type="checkbox"
                  aria-label={agent.name}
                  checked={picked.includes(agent.id)}
                  onChange={(event) => onToggle(agent.id, event.target.checked)}
                />
              </label>
            </li>
          ))}
      </ul>
    </fieldset>
  );
}

export function NewRoomDialog({
  agents,
  onClose,
  onCreated,
}: {
  agents: AgentProfile[];
  onClose(): void;
  onCreated(room: AgentChannel): void;
}) {
  const [name, setName] = useState('');
  const [title, setTitle] = useState('');
  const [instructions, setInstructions] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogOverlay className="preview-overlay">
        <DialogBody asChild aria-describedby={undefined}>
          <form
            className="preview-dialog"
            onSubmit={async (event) => {
              event.preventDefault();
              if (!name.trim() || !picked.length || saving) return;
              setSaving(true);
              setError('');
              try {
                onCreated(
                  await createRoom({
                    name: name.trim(),
                    title: title.trim(),
                    instructions: instructions.trim(),
                    memberAgentIds: picked,
                  }),
                );
              } catch (cause) {
                setError(`The channel couldn’t be created: ${errorMessage(cause)}`);
                setSaving(false);
              }
            }}
          >
            <div className="preview-dialog-head">
              <DialogTitle asChild>
                <h2>New channel</h2>
              </DialogTitle>
              <button type="button" className="topbar-button" aria-label="Close" onClick={onClose}>
                <LineIcon name="x" size={16} />
              </button>
            </div>
            <div className="preview-dialog-body">
              <label className="preview-dialog-field">
                <span>Channel name</span>
                <input
                  value={name}
                  maxLength={80}
                  placeholder="Ex: Lisbon trip"
                  autoFocus
                  onChange={(event) => setName(event.target.value)}
                />
              </label>
              <label className="preview-dialog-field">
                <span>Title</span>
                <input
                  value={title}
                  maxLength={160}
                  placeholder="Describe what this channel does"
                  onChange={(event) => setTitle(event.target.value)}
                />
              </label>
              <label className="preview-dialog-field">
                <span>Instructions</span>
                <textarea
                  value={instructions}
                  maxLength={12000}
                  placeholder="What will this channel work on?"
                  onChange={(event) => setInstructions(event.target.value)}
                />
              </label>
              <AgentPicker
                agents={agents}
                picked={picked}
                onToggle={(id, on) =>
                  setPicked((current) =>
                    on ? [...current, id] : current.filter((item) => item !== id),
                  )
                }
              />
              {error && <Notice>{error}</Notice>}
            </div>
            <div className="preview-dialog-foot">
              <span>
                {picked.length} {picked.length === 1 ? 'agent' : 'agents'}
              </span>
              <span>
                <Button type="button" variant="ghost" onClick={onClose}>
                  Cancel
                </Button>
                <Button type="submit" disabled={!name.trim() || !picked.length || saving}>
                  {saving ? 'Creating…' : 'Create channel'}
                </Button>
              </span>
            </div>
          </form>
        </DialogBody>
      </DialogOverlay>
    </Dialog>
  );
}

export function RoomPanel({
  room,
  agents,
  onChanged,
}: {
  room: AgentChannel;
  agents: AgentProfile[];
  onChanged(): void;
}) {
  const [name, setName] = useSavedField(room.name);
  const [title, setTitle] = useSavedField(room.title);
  const [instructions, setInstructions] = useSavedField(room.instructions);
  const [adding, setAdding] = useState(false);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [error, setError] = useState('');
  const page = usePanelPage();
  const memory = useScopedMemory(memoryPath({ room })).memory;
  useEffect(() => {
    setPanelPage('main');
  }, [room.id]);
  const members = room.memberAgentIds.flatMap(
    (id) => agents.find((agent) => agent.id === id) ?? [],
  );
  const others = agents.filter((agent) => !room.memberAgentIds.includes(agent.id));
  const lead = agents.find((agent) => agent.id === room.leadAgentId) ?? members[0];
  const save = async (change: Parameters<typeof updateRoom>[1]) => {
    setError('');
    try {
      await updateRoom(room.id, change);
      onChanged();
      return true;
    } catch (cause) {
      setError(`The change couldn’t be saved: ${errorMessage(cause)}`);
      return false;
    }
  };
  if (page === 'memories')
    return (
      <Subpage title="Memories">
        <p className="agent-panel-subtitle">Notes every agent uses when it works in {room.name}</p>
        <MemoryList path={memoryPath({ room })} label={room.name} />
      </Subpage>
    );
  return (
    <aside className="agent-panel" aria-label="Channel settings">
      <div className="agent-panel-identity">
        <Face agent={lead} size={62} />
      </div>
      <label className="agent-panel-field">
        <span className="agent-panel-label">Name</span>
        <input
          className="agent-panel-value"
          value={name}
          maxLength={80}
          onChange={(event) => setName(event.target.value)}
          onBlur={() => {
            const next = name.trim();
            if (!next) setName(room.name);
            else if (next !== room.name) void save({ name: next });
          }}
        />
      </label>
      <label className="agent-panel-field">
        <span className="agent-panel-label">Title</span>
        <input
          className="agent-panel-value"
          value={title}
          maxLength={160}
          placeholder="What this channel does"
          onChange={(event) => setTitle(event.target.value)}
          onBlur={() => title.trim() !== room.title && void save({ title: title.trim() })}
        />
      </label>
      <label className="agent-panel-field">
        <span className="agent-panel-label">Instructions</span>
        <textarea
          className="agent-panel-value agent-panel-description"
          value={instructions}
          maxLength={12000}
          placeholder="What will this channel work on?"
          onChange={(event) => setInstructions(event.target.value)}
          onBlur={() =>
            instructions.trim() !== room.instructions &&
            void save({ instructions: instructions.trim() })
          }
        />
      </label>
      {error && <Notice>{error}</Notice>}
      <section className="preview-members" aria-label="Members">
        <h3>Members</h3>
        {members.map((agent) => (
          <div key={agent.id} className="preview-member agent-room-member">
            <Face agent={agent} size={24} />
            <span>{agent.name}</span>
            {agent.id === lead?.id ? (
              <span className="preview-lead">Channel lead</span>
            ) : (
              <button
                type="button"
                className="agent-room-lead"
                onClick={() => void save({ leadAgentId: agent.id })}
              >
                Make lead
              </button>
            )}
            {members.length > 1 && (
              <button
                type="button"
                className="topbar-button"
                aria-label={`Remove ${agent.name}`}
                onClick={() =>
                  void save({
                    removeMemberAgentIds: [agent.id],
                    ...(agent.id === lead?.id
                      ? { leadAgentId: members.find((item) => item.id !== agent.id)!.id }
                      : {}),
                  })
                }
              >
                <LineIcon name="x" size={14} />
              </button>
            )}
          </div>
        ))}
        {others.length > 0 && (
          <button
            type="button"
            className="preview-member is-add"
            aria-expanded={adding}
            onClick={() => setAdding(!adding)}
          >
            <span>
              <LineIcon name="plus" size={16} strokeWidth={2} />
            </span>
            Add member
          </button>
        )}
        {adding &&
          others.map((agent) => (
            <button
              key={agent.id}
              type="button"
              className="preview-member agent-room-candidate"
              onClick={() =>
                void save({ addMemberAgentIds: [agent.id] }).then((ok) => ok && setAdding(false))
              }
            >
              <Face agent={agent} size={24} />
              <span>{agent.name}</span>
            </button>
          ))}
      </section>
      <Section
        title="Channel"
        rows={[
          {
            icon: 'book',
            label: 'Memories',
            value: memory ? `${memory.notes.length} saved` : undefined,
            onSelect: () => setPanelPage('memories'),
          },
        ]}
      />
      <div className="preview-keep">
        <span>Keep memories in this channel</span>
        <button
          type="button"
          role="switch"
          aria-checked={room.isolated}
          aria-label="Keep memories in this channel"
          className="switch"
          onClick={() => void save({ isolated: !room.isolated })}
        >
          <span />
        </button>
      </div>
      <div className="agent-panel-group agent-panel-danger">
        <button
          type="button"
          className="is-destructive"
          onClick={async () => {
            if (!confirmArchive) {
              setConfirmArchive(true);
              return;
            }
            if (await save({ archived: true })) navigate('/');
            else setConfirmArchive(false);
          }}
        >
          {confirmArchive ? `Archive ${room.name}` : 'Archive channel'}
        </button>
      </div>
    </aside>
  );
}
