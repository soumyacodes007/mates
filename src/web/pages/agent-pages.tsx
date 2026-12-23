import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Button, Notice } from '../components/ui';
import { LineIcon } from '../components/line-icons';
import { api, errorMessage } from '../lib/api';
import { usePageData } from '../hooks/use-page-data';
import { useModels } from '../hooks/use-models';
import { ModelPicker } from '../components/models';
import type { ModelSelection } from '../../shared/models';
import { useDictation } from '../hooks/use-dictation';
import {
  agentFaces,
  botImage,
  cancelQueued,
  createAgent,
  editQueued,
  reorderQueued,
  sendQueuedNow,
  agentPath,
  answerIn,
  sendCode,
  sendToAgent,
  stopAgent,
  useAgentHandoffs,
  useScopedMessages,
  type ChatTarget,
  useAgentQueue,
  useAgents,
  type AgentHandoff,
  type AgentProfile,
  type MailboxDelivery,
} from '../lib/agents';
import { navigate } from '../lib/navigation';
import type { Artifact, Message, VerificationRequest } from '../../shared/contracts';
import { codeForAgents } from '../../shared/verification-code';
import { agentBubble, useAppearance } from '../lib/appearance';
import { markAgentSeen } from '../lib/agent-seen';
import { MessageBubble, MessageText } from '../components/message';
import { messagesAreGrouped } from '../lib/chat-messages';
import { formatDateTime, useDateFormat } from '../lib/date-format';
import './agent-pages.css';

const suggestions: [string, string, string][] = [
  ['espressling', 'Inbox Helper', 'Drafts replies and keeps follow-ups from slipping.'],
  ['acornel', 'Trip Planner', 'Compares options and builds practical itineraries.'],
  ['starjar', 'Personal Organizer', 'Turns notes, errands, and tasks into a simple plan.'],
  ['lampy', 'Shopping Scout', 'Compares products, prices, and reviews before I buy.'],
  ['inkling', 'Writing Partner', 'Drafts messages and documents in a natural voice.'],
];

export function CreateAgentPage({
  model,
  onCreated,
}: {
  model?: string;
  onCreated(agent: AgentProfile): void;
}) {
  const [face, setFace] = useState<string>('geodite');
  const [name, setName] = useState('');
  const [help, setHelp] = useState('');
  const cloud = usePageData<{ configured: boolean }>('/api/sandboxes').data?.configured === true;
  const [where, setWhere] = useState<'docker' | 'daytona'>('docker');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const models = useModels().data;
  const [chosen, setChosen] = useState<ModelSelection | null>(null);
  const chosenName = models?.connections
    .find((item) => item.id === chosen?.connectionId)
    ?.models.find((item) => item.id === chosen?.modelId)?.name;
  return (
    <div className="preview-create agent-create">
      <div className="preview-create-center">
        <form
          className="preview-create-form"
          onSubmit={async (event) => {
            event.preventDefault();
            if (!name.trim() || saving) return;
            setSaving(true);
            setError('');
            try {
              onCreated(
                await createAgent({
                  name: name.trim(),
                  instructions: help.trim(),
                  species: face,
                  sandboxMode: cloud ? where : 'docker',
                  defaultModel: chosenName ? chosen : null,
                }),
              );
            } catch (cause) {
              setError(`The agent couldn’t be created: ${errorMessage(cause)}`);
            } finally {
              setSaving(false);
            }
          }}
        >
          <div className="preview-create-avatar">
            <img src={botImage(face, 72)} alt="" width={72} height={72} />
          </div>
          <div className="preview-faces" role="group" aria-label="Agent face">
            {agentFaces.map((bot, index) => (
              <button
                key={bot}
                type="button"
                aria-label={`Agent face ${index + 1}`}
                aria-pressed={face === bot}
                onClick={() => setFace(bot)}
              >
                <img src={botImage(bot, 24)} alt="" width={24} height={24} />
              </button>
            ))}
          </div>
          <label className="preview-create-field">
            <span>Name</span>
            <input
              value={name}
              placeholder="New agent"
              maxLength={80}
              required
              onChange={(event) => setName(event.target.value)}
            />
          </label>
          <label className="preview-create-field">
            <span>What should this agent help with?</span>
            <textarea
              value={help}
              placeholder="Plan trips, compare options, or help with everyday work."
              maxLength={12000}
              onChange={(event) => setHelp(event.target.value)}
            />
          </label>
          {model && (
            <div className="preview-create-field agent-create-model">
              <span>Agent model</span>
              <ModelPicker
                appearance="quiet"
                manageConnections={false}
                target={{
                  title: 'Model for the new agent',
                  value: chosenName ? chosen : null,
                  defaults: [
                    {
                      value: null,
                      label: 'Same as your chat model',
                      model: models?.selection ?? null,
                    },
                  ],
                  save: async (choice) => {
                    setChosen(choice && choice !== 'light' ? choice : null);
                    return true;
                  },
                }}
                label={chosenName ?? model}
              />
            </div>
          )}
          {cloud && (
            <fieldset className="preview-create-field agent-create-where">
              <legend>Where it works</legend>
              {(
                [
                  ['docker', 'Mates’ sandbox', 'Shares the sandbox on this server.'],
                  ['daytona', 'Its own cloud computer', 'A desktop you can watch and take over.'],
                ] as const
              ).map(([value, title, hint]) => (
                <label key={value}>
                  <input
                    type="radio"
                    name="agent-where"
                    checked={where === value}
                    onChange={() => setWhere(value)}
                  />
                  <span>
                    <strong>{title}</strong>
                    <small>{hint}</small>
                  </span>
                </label>
              ))}
            </fieldset>
          )}
          {error && <Notice>{error}</Notice>}
          <div className="preview-create-submit">
            <Button type="submit" disabled={!name.trim() || saving}>
              {saving ? 'Creating…' : 'Create agent'}
            </Button>
          </div>
        </form>
      </div>
      <section className="preview-suggestions" aria-labelledby="agent-suggestions">
        <h2 id="agent-suggestions">Suggestions</h2>
        <ul>
          {suggestions.map(([bot, title, text]) => (
            <li key={title}>
              <button
                type="button"
                onClick={() => {
                  setFace(bot);
                  setName(title);
                  setHelp(text);
                }}
              >
                <img src={botImage(bot, 42)} alt="" width={42} height={42} />
                <span>
                  <strong>{title}</strong>
                  <small>{text}</small>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

type PendingFile = { key: string; name: string; artifact?: Artifact; error?: string };

export function MessageBox({
  name,
  above,
  attach = false,
  onSend,
}: {
  name: string;
  above?: ReactNode;
  attach?: boolean;
  onSend(text: string, attachments: Artifact[]): Promise<void>;
}) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [files, setFiles] = useState<PendingFile[]>([]);
  const picker = useRef<HTMLInputElement>(null);
  const uploading = files.some((file) => !file.artifact && !file.error);
  const ready = files.flatMap((file) => (file.artifact ? [file.artifact] : []));
  const canSend = Boolean(text.trim() || ready.length) && !uploading && !sending;
  const upload = async (chosen: File[]) => {
    const added = chosen.map((file) => ({ key: crypto.randomUUID(), name: file.name, file }));
    setFiles((current) => [...current, ...added.map(({ key, name }) => ({ key, name }))]);
    for (const { key, file } of added) {
      const body = new FormData();
      body.append('file', file);
      try {
        const artifact = await api<Artifact>('/api/uploads', { method: 'POST', body });
        setFiles((current) =>
          current.map((item) => (item.key === key ? { ...item, artifact } : item)),
        );
      } catch (cause) {
        setFiles((current) =>
          current.map((item) =>
            item.key === key ? { ...item, error: errorMessage(cause) } : item,
          ),
        );
      }
    }
  };
  const dictation = useDictation((spoken) =>
    setText((current) => (current.trim() ? `${current.trimEnd()} ${spoken}` : spoken)),
  );
  const send = async () => {
    const value = text.trim();
    if (!canSend) return;
    setSending(true);
    setError('');
    try {
      await onSend(value, ready);
      setText('');
      setFiles([]);
    } catch (cause) {
      setError(`The message couldn’t be sent: ${errorMessage(cause)}`);
    } finally {
      setSending(false);
    }
  };
  return (
    <div className="preview-composer-wrap agent-page-composer">
      {above}
      {(error || dictation.error) && <Notice>{error || dictation.error}</Notice>}
      {files.length > 0 && (
        <ul className="agent-files" aria-label="Attached files">
          {files.map((file) => (
            <li
              key={file.key}
              data-state={file.error ? 'failed' : file.artifact ? 'ready' : 'uploading'}
            >
              <span>
                {file.name}
                {file.error ? ` · ${file.error}` : file.artifact ? '' : ' · Uploading…'}
              </span>
              <button
                type="button"
                aria-label={`Remove ${file.name}`}
                onClick={() =>
                  setFiles((current) => current.filter((item) => item.key !== file.key))
                }
              >
                <LineIcon name="xcirc" size={14} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <form
        className={`preview-composer${attach ? ' has-attach' : ''}`}
        onSubmit={(event) => {
          event.preventDefault();
          void send();
        }}
      >
        {attach && (
          <>
            <button
              type="button"
              className="preview-round is-muted"
              aria-label="Attach files"
              disabled={sending}
              onClick={() => picker.current?.click()}
            >
              <LineIcon name="plus" size={16} strokeWidth={2} />
            </button>
            <input
              ref={picker}
              type="file"
              multiple
              tabIndex={-1}
              className="sr-only"
              aria-label="Choose files"
              onChange={(event) => {
                void upload(Array.from(event.target.files ?? []));
                event.target.value = '';
              }}
            />
          </>
        )}
        <input
          aria-label={`Message ${name}`}
          placeholder={`Message ${name}`}
          value={text}
          maxLength={32000}
          onChange={(event) => setText(event.target.value)}
        />
        <span className="preview-composer-end">
          <button
            type="button"
            className="preview-round is-muted"
            data-recording={dictation.phase === 'recording' || undefined}
            aria-label={
              dictation.phase === 'recording'
                ? 'Stop recording'
                : dictation.phase === 'transcribing'
                  ? 'Turning speech into text'
                  : 'Speak your message'
            }
            aria-pressed={dictation.phase === 'recording'}
            disabled={dictation.phase === 'transcribing'}
            onClick={() =>
              dictation.phase === 'recording' ? dictation.stop() : void dictation.start()
            }
          >
            <LineIcon
              name={dictation.phase === 'recording' ? 'xcirc' : 'mic'}
              size={16}
              strokeWidth={2}
            />
          </button>
          <button
            type="submit"
            className="preview-round is-strong"
            aria-label="Send"
            disabled={!canSend}
          >
            <LineIcon name="send2" size={16} strokeWidth={2} />
          </button>
        </span>
      </form>
    </div>
  );
}

function QueueRow({
  agentId,
  item,
  index,
  ids,
  onChanged,
}: {
  agentId: string;
  item: MailboxDelivery;
  index: number;
  ids: string[];
  onChanged(): void;
}) {
  const [editing, setEditing] = useState(false);
  const [over, setOver] = useState(false);
  const [draft, setDraft] = useState(item.text);
  const [error, setError] = useState('');
  const act = async (work: () => Promise<void>) => {
    setError('');
    try {
      await work();
      onChanged();
    } catch (cause) {
      setError(errorMessage(cause));
    }
  };
  return (
    <li
      draggable={!editing}
      data-over={over || undefined}
      onDragStart={(event) => {
        event.dataTransfer.setData('application/x-mates-queue', item.id);
        event.dataTransfer.effectAllowed = 'move';
      }}
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes('application/x-mates-queue')) return;
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => {
        event.preventDefault();
        setOver(false);
        const dragged = event.dataTransfer.getData('application/x-mates-queue');
        if (!dragged || dragged === item.id) return;
        const next = ids.filter((id) => id !== dragged);
        next.splice(index, 0, dragged);
        void act(() => reorderQueued(agentId, next));
      }}
    >
      <span className="agent-queue-grip" aria-hidden="true">
        <LineIcon name="grip" size={15} strokeWidth={2} />
      </span>
      {editing ? (
        <form
          className="agent-queue-edit"
          onSubmit={(event) => {
            event.preventDefault();
            const value = draft.trim();
            if (!value) return;
            void act(() => editQueued(agentId, item.id, value)).then(() => setEditing(false));
          }}
        >
          <span className="preview-queue-chip">Editing</span>
          <input
            aria-label="Queued message"
            value={draft}
            maxLength={32000}
            autoFocus
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Escape') return;
              setDraft(item.text);
              setEditing(false);
            }}
          />
        </form>
      ) : (
        <span className="preview-queue-text">
          {error ? (
            <span className="agent-queue-error">{error}</span>
          ) : (
            [item.text, ...item.attachments.map((file) => file.name)].filter(Boolean).join(' · ')
          )}
        </span>
      )}
      <span className="preview-queue-actions">
        {index > 0 && (
          <button
            type="button"
            className="topbar-button"
            aria-label="Move up"
            onClick={() =>
              void act(() =>
                reorderQueued(agentId, [
                  ...ids.slice(0, index - 1),
                  item.id,
                  ids[index - 1]!,
                  ...ids.slice(index + 1),
                ]),
              )
            }
          >
            <LineIcon name="arrowup" size={16} />
          </button>
        )}
        <button
          type="button"
          className="topbar-button"
          aria-label="Stop and send now"
          title="Stop and send now"
          onClick={() => void act(() => sendQueuedNow(agentId, item.id))}
        >
          <LineIcon name="send2" size={16} />
        </button>
        <button
          type="button"
          className="topbar-button"
          aria-label="Edit message"
          aria-pressed={editing}
          onClick={() => {
            setDraft(item.text);
            setEditing(!editing);
          }}
        >
          <LineIcon name="edit" size={16} />
        </button>
        <button
          type="button"
          className="topbar-button"
          aria-label="Delete message"
          onClick={() => void act(() => cancelQueued(agentId, item.id))}
        >
          <LineIcon name="trash" size={16} />
        </button>
      </span>
    </li>
  );
}

export function ScopedMessage({
  target,
  message,
  grouped = false,
  codeRequest,
  refresh,
}: {
  target: ChatTarget;
  message: Message;
  grouped?: boolean;
  codeRequest?: 'otp' | 'payment';
  refresh(): Promise<unknown>;
}) {
  return (
    <MessageBubble
      message={message}
      grouped={grouped}
      codeRequest={codeRequest}
      onAnswer={async (value, answer) => {
        await answerIn(target, message.id, value, { questionAnswer: answer });
        await refresh();
        return true;
      }}
      onApprove={
        message.approval
          ? async (approved, label) => {
              await answerIn(target, message.id, label, {
                approvalAnswer: { approvalId: message.approval!.id, approved },
              });
              await refresh();
              return true;
            }
          : undefined
      }
    />
  );
}

export async function sendScopedCode(
  target: ChatTarget,
  codes: VerificationRequest[],
  text: string,
) {
  if (!codes.length || !codeForAgents(text)) return false;
  if (codes.length > 1)
    throw new Error(
      'More than one sign-in needs a code here. Stop the one you don’t need, then send the code again.',
    );
  await sendCode(target, codes[0]!.id, text);
  return true;
}

function AgentLetter({ message, sender }: { message: Message; sender?: AgentProfile }) {
  const dateFormat = useDateFormat();
  return (
    <div className="agent-letter">
      <p className="agent-letter-from">
        Message from
        <img src={botImage(sender?.avatar.species, 18)} alt="" width={18} height={18} />
        <strong>{sender?.name ?? 'another agent'}</strong>
        <time dateTime={message.createdAt}>{formatDateTime(message.createdAt, dateFormat)}</time>
      </p>
      <div className="agent-letter-text">
        <MessageText text={message.text} />
      </div>
    </div>
  );
}

function HandoffMarker({
  verb,
  agent,
  at,
  text,
}: {
  verb: string;
  agent?: AgentProfile;
  at: string;
  text: string;
}) {
  const dateFormat = useDateFormat();
  const [open, setOpen] = useState(false);
  return (
    <div className="agent-handoff">
      <button
        type="button"
        className="preview-marker"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <span>{verb}</span>
        <span className="preview-marker-agent">
          <img src={botImage(agent?.avatar.species, 16)} alt="" width={16} height={16} />
          {agent?.name ?? 'a removed agent'}
        </span>
        <time dateTime={at}>{formatDateTime(at, dateFormat)}</time>
        <LineIcon name="chev" size={14} strokeWidth={2} />
      </button>
      {open && (
        <div className="agent-handoff-text">
          <MessageText text={text} />
        </div>
      )}
    </div>
  );
}

const handoffActive = (item: AgentHandoff) =>
  item.needsOwner || item.status === 'queued' || item.status === 'running';

function HandoffTray({
  handoffs,
  agents,
  messages,
}: {
  handoffs: AgentHandoff[];
  agents: AgentProfile[];
  messages: Message[];
}) {
  const [open, setOpen] = useState(true);
  const first = handoffs.find(handoffActive);
  if (!first) return null;
  const start =
    messages
      .filter(
        (message) =>
          message.role === 'user' &&
          (message.senderKind ?? 'owner') === 'owner' &&
          message.createdAt <= first.createdAt,
      )
      .at(-1)?.createdAt ?? first.createdAt;
  const round = handoffs.filter((item) => item.createdAt >= start);
  const byId = (id: string) => agents.find((item) => item.id === id);
  const working = [
    ...new Set(
      round.filter((item) => item.status === 'running').map((item) => item.recipientAgentId),
    ),
  ].flatMap((id) => byId(id) ?? []);
  const replied = round.filter((item) => item.reply).length;
  return (
    <section className="preview-tray" aria-label="Waiting for replies">
      <button
        type="button"
        className="preview-tray-head"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <LineIcon name="chev" size={14} strokeWidth={2} />
        <span>
          <b>Waiting for replies</b>
          {working.length > 0 && (
            <span>
              {' · '}
              {working.map((item) => item.name).join(', ')} {working.length > 1 ? 'are' : 'is'}{' '}
              working
            </span>
          )}
        </span>
        <small>
          {replied}/{round.length}
        </small>
      </button>
      {open && (
        <ol>
          {round.map((item) => {
            const recipient = byId(item.recipientAgentId);
            const state = item.reply
              ? 'Replied'
              : item.needsOwner
                ? 'Needs you'
                : item.status === 'running'
                  ? 'Working'
                  : item.status === 'queued'
                    ? 'Queued'
                    : 'Didn’t reply';
            return (
              <li key={item.id}>
                {item.reply ? (
                  <span className="preview-done">
                    <LineIcon name="check" size={9} strokeWidth={3.5} />
                  </span>
                ) : handoffActive(item) ? (
                  <span className="preview-spin" aria-hidden="true" />
                ) : (
                  <LineIcon name="x" size={14} strokeWidth={2.4} />
                )}
                <img src={botImage(recipient?.avatar.species, 16)} alt="" width={16} height={16} />
                <button
                  type="button"
                  className="preview-tray-text agent-handoff-open"
                  disabled={!recipient}
                  onClick={() => recipient && navigate(agentPath(recipient))}
                >
                  <b>{recipient?.name ?? 'A removed agent'}</b>
                  <span>{(item.reply?.text ?? item.text).split('\n')[0]}</span>
                </button>
                <span className={`preview-tray-state${item.reply ? ' is-done' : ''}`}>{state}</span>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}

export function AgentDmPage({ agent }: { agent: AgentProfile }) {
  const { agents: allAgents } = useAgents();
  const { queue, refresh: refreshQueue } = useAgentQueue(agent.id);
  const { handoffs, refresh: refreshHandoffs } = useAgentHandoffs(agent.id);
  const running = queue.find((item) => item.status === 'running');
  const waiting = queue.filter((item) => item.status === 'queued' && item.senderKind === 'owner');
  const ids = waiting.map((item) => item.id);
  const {
    messages,
    codes,
    loaded,
    working: turnActive,
    refresh: refreshMessages,
  } = useScopedMessages(
    { agentId: agent.id },
    Boolean(running || queue.length || handoffs.some(handoffActive)),
  );
  const working = Boolean(running) || turnActive;
  const [stopError, setStopError] = useState('');
  const refresh = async () => {
    await Promise.all([refreshQueue(), refreshMessages(), refreshHandoffs()]);
  };
  const updates = new Map(
    handoffs.flatMap((item) => (item.reply ? [[item.reply.messageId, item] as const] : [])),
  );
  const timeline = [
    ...messages.map((message, index) => ({ at: message.createdAt, message, index })),
    ...handoffs.map((handoff) => ({ at: handoff.createdAt, handoff })),
  ].sort((a, b) => a.at.localeCompare(b.at));
  const codeRequests = new Map(
    codes.flatMap((request) => {
      const target = messages.findLast(
        (message) => message.role === 'assistant' && message.turnId === request.turnId,
      );
      return target ? [[target.id, request.kind] as const] : [];
    }),
  );
  const showRunningBubble =
    Boolean(running) &&
    !messages.some((message) => message.role === 'user' && message.text === running?.text);
  const hasConversation = messages.length > 0 || Boolean(running);
  useAppearance();
  const dateFormat = useDateFormat();
  const replies = agent.latest?.replies;
  useEffect(() => {
    if (replies !== undefined) markAgentSeen(agent.id, replies);
  }, [agent.id, replies]);
  const bubble = agentBubble(agent);
  return (
    <div
      className="agent-page"
      style={bubble ? ({ '--user-bubble': bubble } as CSSProperties) : undefined}
    >
      <div className="agent-page-body">
        {hasConversation ? (
          <div className="agent-page-thread">
            <div className="chat-page agent-messages">
              <div className="messages" role="log" aria-label="Conversation" aria-live="polite">
                {timeline.map((entry) => {
                  if ('handoff' in entry)
                    return (
                      <HandoffMarker
                        key={`sent-${entry.handoff.id}`}
                        verb="Messaged"
                        agent={allAgents.find((item) => item.id === entry.handoff.recipientAgentId)}
                        at={entry.handoff.createdAt}
                        text={entry.handoff.text}
                      />
                    );
                  const { message, index } = entry;
                  const update = updates.get(message.id);
                  if (update)
                    return (
                      <HandoffMarker
                        key={message.id}
                        verb="Update from"
                        agent={allAgents.find((item) => item.id === update.recipientAgentId)}
                        at={message.createdAt}
                        text={message.text}
                      />
                    );
                  return message.role === 'user' && message.senderKind === 'agent' ? (
                    <AgentLetter
                      key={message.id}
                      message={message}
                      sender={allAgents.find((item) => item.id === message.senderAgentId)}
                    />
                  ) : (
                    <ScopedMessage
                      key={message.id}
                      target={{ agentId: agent.id }}
                      message={message}
                      grouped={messagesAreGrouped(messages[index - 1], message, dateFormat)}
                      codeRequest={codeRequests.get(message.id)}
                      refresh={refresh}
                    />
                  );
                })}
              </div>
            </div>
            {showRunningBubble && running && (
              <div className="preview-user">
                <div className="preview-bubble is-sent">{running.text}</div>
              </div>
            )}
            {working && (
              <div className="preview-working">
                <i />
                <i />
                <i />
                {agent.name} is working on it…
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={async () => {
                    setStopError('');
                    try {
                      await stopAgent(agent.id);
                    } catch (cause) {
                      setStopError(`${agent.name} couldn’t be stopped: ${errorMessage(cause)}`);
                    }
                    await refresh();
                  }}
                >
                  Stop
                </Button>
              </div>
            )}
            {stopError && <Notice>{stopError}</Notice>}
          </div>
        ) : (
          loaded && (
            <div className="welcome">
              <img src={botImage(agent.avatar.species, 46)} alt="" width={46} height={46} />
              <h2>{agent.name} is ready.</h2>
              <p>Ask, then watch it work.</p>
            </div>
          )
        )}
      </div>
      <MessageBox
        name={agent.name}
        attach
        onSend={async (text, attachments) => {
          if (attachments.length || !(await sendScopedCode({ agentId: agent.id }, codes, text)))
            await sendToAgent(agent.id, text, attachments);
          await refresh();
        }}
        above={
          <>
            <HandoffTray handoffs={handoffs} agents={allAgents} messages={messages} />
            {waiting.length > 0 && (
              <section className="preview-queue" aria-label="Message queue">
                <ol>
                  {waiting.map((item, index) => (
                    <QueueRow
                      key={item.id}
                      agentId={agent.id}
                      item={item}
                      index={index}
                      ids={ids}
                      onChanged={() => void refresh()}
                    />
                  ))}
                </ol>
              </section>
            )}
          </>
        }
      />
    </div>
  );
}
