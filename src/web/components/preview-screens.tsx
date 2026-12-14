import { useState, type ReactNode } from 'react';
import { navigate } from '../lib/navigation';
import { LineIcon, type LineIconName } from './line-icons';
import { Button } from './ui';

type AgentKey = 'inbox' | 'cal' | 'research' | 'trip' | 'stock';
type Status = 'working' | 'waiting' | 'unread' | 'failed';

const agents: Record<AgentKey, { name: string; bot: string }> = {
  inbox: { name: 'Inbox Helper', bot: 'espressling' },
  cal: { name: 'Calendar Keeper', bot: 'sandkin' },
  research: { name: 'Research Scout', bot: 'toadling' },
  trip: { name: 'Trip Planner', bot: 'acornel' },
  stock: { name: 'Stock Watcher', bot: 'geodite' },
};

const rows: {
  key: AgentKey;
  time: string;
  preview: string;
  status?: Status;
  chip?: string;
}[] = [
  { key: 'inbox', time: '11:06 PM', preview: 'Drafting 2 replies', status: 'working' },
  {
    key: 'cal',
    time: '10:58 PM',
    preview: 'Move your 3pm with Lena to Thursday?',
    status: 'waiting',
    chip: 'Approval',
  },
  {
    key: 'research',
    time: '10:53 PM',
    preview: 'Copenhagen hotels: 3 near the metro',
    status: 'unread',
  },
  { key: 'trip', time: 'Yesterday', preview: 'Booked: table for two at Tasca, 8 PM' },
  { key: 'stock', time: 'Mon', preview: 'Daily market report didn’t run', status: 'failed' },
];

const room: AgentKey[] = ['trip', 'research', 'cal'];

export const previewPaths = [
  '/agents/new',
  '/preview/channel',
  '/preview/channel/new',
  '/preview/agent-to-agent',
  '/preview/queue',
] as const;

export function isPreviewPath(path: string) {
  return (previewPaths as readonly string[]).includes(path);
}

export function Bot({ bot, size }: { bot: string; size: number }) {
  return (
    <img
      className="preview-bot"
      src={`/bots/${bot}-${size}.png`}
      alt=""
      width={size}
      height={size}
    />
  );
}

function Avatar({ agent, size }: { agent: AgentKey; size: number }) {
  return <Bot bot={agents[agent].bot} size={size} />;
}

function Badge({ status }: { status: Status }) {
  return (
    <span className="agent-row-badge" data-status={status}>
      {status === 'working' ? (
        <>
          <i />
          <i />
          <i />
        </>
      ) : status === 'waiting' ? (
        <LineIcon name="alert" size={12} strokeWidth={2.6} />
      ) : status === 'failed' ? (
        <LineIcon name="x" size={11} strokeWidth={3} />
      ) : (
        '2'
      )}
    </span>
  );
}

function DemoList({
  selected,
  overrides = {},
  channel,
}: {
  selected?: AgentKey | 'channel';
  overrides?: Partial<Record<AgentKey, { time: string; preview: string; status?: Status }>>;
  channel?: boolean;
}) {
  const link = (key: AgentKey) =>
    key === 'trip' ? '/preview/agent-to-agent' : key === 'inbox' ? '/preview/queue' : '/agents/new';
  return (
    <aside className="agent-list" aria-label="Agents">
      <div className="agent-list-find">
        <button type="button" className="agent-list-search">
          <LineIcon name="search" size={16} />
          <span>Search</span>
        </button>
        <span className="agent-list-filter" aria-hidden="true">
          <LineIcon name="funnel" size={16} />
        </span>
        <button
          type="button"
          className="agent-list-new"
          aria-label="New agent"
          onClick={() => navigate('/agents/new')}
        >
          <LineIcon name="plus" size={20} strokeWidth={2.2} />
        </button>
      </div>
      <div className="agent-list-tabs">
        <div role="tablist" aria-label="Show agents">
          <button type="button" role="tab" aria-selected>
            All
          </button>
          <button type="button" role="tab" aria-selected={false}>
            Unread
            <span className="agent-list-count">2</span>
          </button>
        </div>
        <span className="agent-list-tabs-edit" aria-hidden="true">
          <LineIcon name="sliders" size={16} />
        </span>
      </div>
      <div className="agent-list-rows">
        {channel && (
          <a
            href="/preview/channel"
            className="agent-row"
            aria-current={selected === 'channel' ? 'page' : undefined}
            onClick={(event) => {
              event.preventDefault();
              navigate('/preview/channel');
            }}
          >
            <span className="agent-row-avatar">
              <Avatar agent="trip" size={46} />
              <span className="agent-row-badge preview-more">+2</span>
            </span>
            <span className="agent-row-text">
              <span className="agent-row-top">
                <strong>Copenhagen trip</strong>
                <time>11:20 PM</time>
              </span>
              <span className="agent-row-preview">Research Scout is working</span>
            </span>
          </a>
        )}
        {rows.map((row) => {
          const value = { ...row, ...overrides[row.key] };
          return (
            <a
              key={row.key}
              href={link(row.key)}
              className="agent-row"
              aria-current={selected === row.key ? 'page' : undefined}
              onClick={(event) => {
                event.preventDefault();
                navigate(link(row.key));
              }}
            >
              <span className="agent-row-avatar">
                <Avatar agent={row.key} size={46} />
                {value.status && <Badge status={value.status} />}
              </span>
              <span className="agent-row-text">
                <span className="agent-row-top">
                  <span className="preview-row-name">
                    <strong>{agents[row.key].name}</strong>
                    {row.chip && (
                      <span className="preview-row-chip">
                        <LineIcon name="alert" size={11} strokeWidth={2.4} />
                        {row.chip}
                      </span>
                    )}
                  </span>
                  <time>{value.time}</time>
                </span>
                <span className="agent-row-preview">{value.preview}</span>
              </span>
            </a>
          );
        })}
      </div>
    </aside>
  );
}

function IconButton({
  icon,
  label,
  active,
  size = 16,
  onClick,
}: {
  icon: LineIconName;
  label: string;
  active?: boolean;
  size?: number;
  onClick?(): void;
}) {
  return (
    <button
      type="button"
      className={`topbar-button${active ? ' is-active' : ''}`}
      aria-label={label}
      onClick={onClick}
    >
      <LineIcon name={icon} size={size} />
    </button>
  );
}

function ModelButton() {
  return (
    <span className="topbar-model">
      <LineIcon name="spark" size={14} strokeWidth={1.8} fill="currentColor" />
      <span className="topbar-model-name">Claude Sonnet 5.5</span>
      <span className="topbar-model-provider">· High</span>
      <LineIcon name="chev" size={14} />
    </span>
  );
}

export function PreviewHeader({ path }: { path: string }) {
  if (path === '/agents/new')
    return (
      <header className="chat-header">
        <span className="agent-tab">
          <Avatar agent="stock" size={18} />
          Create a new agent
        </span>
      </header>
    );
  const channel = path.startsWith('/preview/channel');
  const queue = path === '/preview/queue';
  return (
    <>
      <header className="chat-header">
        <div className="preview-header-start">
          <span className="agent-tab">
            <Avatar agent={queue ? 'inbox' : 'trip'} size={18} />
            {channel ? 'Copenhagen trip' : queue ? 'Inbox Helper' : 'Trip Planner'}
          </span>
          <IconButton
            icon="plus"
            label={channel ? 'New channel' : 'New chat'}
            onClick={channel ? () => navigate('/preview/channel/new') : undefined}
          />
          <IconButton icon="chev" label="All chats" />
        </div>
        <div className="chat-header-end">
          {!channel && <ModelButton />}
          <IconButton icon="pin" label="Pin" />
          <IconButton icon="panel" label="Side panel" active={channel} />
        </div>
      </header>
      {channel && (
        <div className="agent-panel-bar">
          <span className="agent-panel-tab">
            <LineIcon name="gear" size={14} />
            Channel settings
          </span>
          <IconButton icon="plus" label="Add pane" size={14} />
          <IconButton icon="expand" label="Maximize" size={14} />
          <IconButton icon="panel" label="Close panel" size={14} />
        </div>
      )}
    </>
  );
}

function UserMessage({ children }: { children: ReactNode }) {
  return (
    <div className="preview-user">
      <div className="preview-bubble is-sent">{children}</div>
    </div>
  );
}

function AgentMessage({ children }: { children: ReactNode }) {
  return <div className="preview-bubble">{children}</div>;
}

function AuthorMessage({
  agent,
  lead,
  children,
}: {
  agent: AgentKey;
  lead?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="preview-author">
      <span className="preview-author-avatar">
        <Avatar agent={agent} size={32} />
      </span>
      <span className="preview-author-name">
        {agents[agent].name}
        {lead && <span className="preview-lead">Channel lead</span>}
      </span>
      <div className="preview-bubble">{children}</div>
    </div>
  );
}

function Marker({
  verb,
  agent,
  when,
  chevron,
}: {
  verb: string;
  agent: AgentKey;
  when: string;
  chevron?: boolean;
}) {
  return (
    <div className="preview-marker">
      <span>{verb}</span>
      <span className="preview-marker-agent">
        <Avatar agent={agent} size={16} />
        {agents[agent].name}
      </span>
      <time>{when}</time>
      {chevron && <LineIcon name="chev" size={14} strokeWidth={2} />}
    </div>
  );
}

function Composer({ name, above }: { name: string; above?: ReactNode }) {
  return (
    <div className="preview-composer-wrap">
      {above}
      <div className="preview-composer">
        <span className="preview-round is-muted">
          <LineIcon name="plus" size={16} strokeWidth={2} />
        </span>
        <input aria-label={`Message ${name}`} placeholder={`Message ${name}`} />
        <span className="preview-composer-end">
          <span className="preview-round is-muted">
            <LineIcon name="mic" size={16} strokeWidth={2} />
          </span>
          <span className="preview-round is-strong">
            <LineIcon name="wave" size={16} strokeWidth={2} />
          </span>
        </span>
      </div>
    </div>
  );
}

function PreviewFlag({ children }: { children: ReactNode }) {
  return <p className="preview-flag">{children}</p>;
}

function CreateAgent() {
  const faces = [
    'geodite',
    'espressling',
    'sandkin',
    'toadling',
    'acornel',
    'inkling',
    'orbkin',
    'lampy',
    'keycapling',
  ];
  const suggestions: [string, string, string][] = [
    ['espressling', 'Inbox Helper', 'Drafts replies and keeps follow-ups from slipping.'],
    ['acornel', 'Trip Planner', 'Compares options and builds practical itineraries.'],
    ['starjar', 'Personal Organizer', 'Turns notes, errands, and tasks into a simple plan.'],
    ['lampy', 'Shopping Scout', 'Compares products, prices, and reviews before I buy.'],
    ['inkling', 'Writing Partner', 'Drafts messages and documents in a natural voice.'],
  ];
  const [face, setFace] = useState(0);
  const [name, setName] = useState('');
  const [help, setHelp] = useState('');
  const [created, setCreated] = useState(false);
  return (
    <div className="preview-create">
      <div className="preview-create-center">
        <form
          className="preview-create-form"
          onSubmit={(event) => {
            event.preventDefault();
            setCreated(true);
          }}
        >
          <div className="preview-create-avatar">
            <Bot bot={faces[face]!} size={72} />
          </div>
          <div className="preview-faces" role="group" aria-label="Agent face">
            {faces.map((bot, index) => (
              <button
                key={bot}
                type="button"
                aria-label={`Agent face ${index + 1}`}
                aria-pressed={face === index}
                onClick={() => setFace(index)}
              >
                <Bot bot={bot} size={24} />
              </button>
            ))}
          </div>
          <label className="preview-create-field">
            <span>Name</span>
            <input
              value={name}
              placeholder="New agent"
              onChange={(event) => setName(event.target.value)}
            />
          </label>
          <label className="preview-create-field">
            <span>What should this agent help with?</span>
            <textarea
              value={help}
              placeholder="Plan trips, compare options, or help with everyday work."
              onChange={(event) => setHelp(event.target.value)}
            />
          </label>
          <label className="preview-create-field">
            <span>Agent model</span>
            <button type="button" className="preview-create-model">
              <LineIcon name="spark" size={14} strokeWidth={1.8} fill="currentColor" />
              <span>Claude Sonnet 5.5 · High</span>
              <LineIcon name="chev" size={14} strokeWidth={2} />
            </button>
          </label>
          <div className="preview-create-submit">
            <Button type="submit">Create agent</Button>
          </div>
          {created && (
            <PreviewFlag>
              Preview: Nod runs one agent for now, so this form doesn’t create one yet.
            </PreviewFlag>
          )}
        </form>
      </div>
      <section className="preview-suggestions" aria-labelledby="preview-suggestions">
        <h2 id="preview-suggestions">Suggestions</h2>
        <ul>
          {suggestions.map(([bot, title, text]) => (
            <li key={title}>
              <button
                type="button"
                onClick={() => {
                  setName(title);
                  setHelp(text);
                }}
              >
                <Bot bot={bot} size={42} />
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

function PanelSection({
  title,
  rows,
}: {
  title: string;
  rows: { icon: LineIconName; label: string; value?: string; trailing?: LineIconName }[];
}) {
  return (
    <section className="agent-panel-section" aria-label={title}>
      <h3>{title}</h3>
      <div className="agent-panel-group">
        {rows.map((row) => (
          <button key={row.label} type="button" className="agent-panel-row">
            <span className="agent-panel-row-label">
              <LineIcon name={row.icon} size={14} />
              {row.label}
            </span>
            <span className="agent-panel-row-end">
              {row.value && <span className="agent-panel-row-value">{row.value}</span>}
              <LineIcon name={row.trailing ?? 'right'} size={14} />
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}

function ChannelPanel() {
  const [keep, setKeep] = useState(false);
  return (
    <aside className="agent-panel" aria-label="Channel settings">
      <div className="agent-panel-identity">
        <Avatar agent="trip" size={62} />
        <span className="agent-panel-edit" aria-hidden="true">
          <LineIcon name="pen" size={11} strokeWidth={2.4} />
        </span>
      </div>
      <label className="agent-panel-field">
        <span className="agent-panel-label">Name</span>
        <input className="agent-panel-value" defaultValue="Copenhagen trip" />
      </label>
      <label className="agent-panel-field">
        <span className="agent-panel-label">Title</span>
        <input className="agent-panel-value" defaultValue="Plan the March weekend" />
      </label>
      <label className="agent-panel-field">
        <span className="agent-panel-label">Instructions</span>
        <textarea
          className="agent-panel-value agent-panel-description"
          defaultValue="Find a free weekend, a hotel near the metro and a dinner booking. Ask before paying for anything."
        />
      </label>
      <section className="preview-members" aria-label="Members">
        <h3>Members</h3>
        {room.map((agent, index) => (
          <div key={agent} className="preview-member">
            <Avatar agent={agent} size={24} />
            <span>{agents[agent].name}</span>
            {index === 0 && <span className="preview-lead">Channel lead</span>}
          </div>
        ))}
        <button type="button" className="preview-member is-add">
          <span>
            <LineIcon name="plus" size={16} strokeWidth={2} />
          </span>
          Add member
        </button>
      </section>
      <PanelSection
        title="Channel"
        rows={[
          { icon: 'book', label: 'Memories', value: '3 saved' },
          { icon: 'folder', label: 'Folders' },
          { icon: 'globe', label: 'Browser', value: 'Every member', trailing: 'chev' },
          { icon: 'cal', label: 'Routines', value: '1' },
        ]}
      />
      <div className="preview-keep">
        <span>Keep memories in this channel</span>
        <button
          type="button"
          role="switch"
          aria-checked={keep}
          aria-label="Keep memories in this channel"
          className="switch"
          onClick={() => setKeep(!keep)}
        >
          <span />
        </button>
      </div>
      <div className="agent-panel-group preview-channel-actions">
        {(
          [
            [
              'New conversation',
              'The members forget the earlier messages. The channel setup stays.',
              'Start',
            ],
            ['Compact context', '', 'Compact'],
            ['Delete history', '', 'Delete'],
          ] as const
        ).map(([title, hint, action]) => (
          <div key={title} className="preview-channel-action">
            <span>
              <span>{title}</span>
              {hint && <small>{hint}</small>}
            </span>
            <Button
              variant={action === 'Delete' ? 'destructive' : 'outline'}
              size="sm"
              type="button"
            >
              {action}
            </Button>
          </div>
        ))}
      </div>
    </aside>
  );
}

function NewChannelDialog() {
  const [picked, setPicked] = useState<Record<AgentKey, boolean>>({
    trip: true,
    research: true,
    cal: true,
    inbox: false,
    stock: false,
  });
  const [query, setQuery] = useState('');
  const count = Object.values(picked).filter(Boolean).length;
  const close = () => navigate('/preview/channel');
  return (
    <div
      className="preview-overlay"
      onClick={(event) => event.target === event.currentTarget && close()}
    >
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby="preview-new-channel"
        className="preview-dialog"
        onSubmit={(event) => {
          event.preventDefault();
          close();
        }}
        onKeyDown={(event) => event.key === 'Escape' && close()}
      >
        <div className="preview-dialog-head">
          <h2 id="preview-new-channel">New channel</h2>
          <IconButton icon="x" label="Close new channel" onClick={close} />
        </div>
        <div className="preview-dialog-body">
          <label className="preview-dialog-field">
            <span>Channel name</span>
            <input defaultValue="Copenhagen trip" placeholder="Ex: Project Falcon" autoFocus />
          </label>
          <label className="preview-dialog-field">
            <span>Title</span>
            <input placeholder="Describe what this channel does" />
          </label>
          <label className="preview-dialog-field">
            <span>Instructions</span>
            <textarea placeholder="What will this channel work on?" />
          </label>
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
              {(['trip', 'research', 'cal', 'inbox'] as AgentKey[])
                .filter((agent) =>
                  agents[agent].name.toLowerCase().includes(query.trim().toLowerCase()),
                )
                .map((agent) => (
                  <li key={agent}>
                    <label>
                      <Avatar agent={agent} size={24} />
                      <span>{agents[agent].name}</span>
                      <input
                        type="checkbox"
                        checked={picked[agent]}
                        onChange={(event) =>
                          setPicked((current) => ({ ...current, [agent]: event.target.checked }))
                        }
                      />
                    </label>
                  </li>
                ))}
            </ul>
          </fieldset>
        </div>
        <div className="preview-dialog-foot">
          <span>
            {count} {count === 1 ? 'agent' : 'agents'}
          </span>
          <span>
            <Button type="button" variant="ghost" onClick={close}>
              Cancel
            </Button>
            <Button type="submit">Create channel</Button>
          </span>
        </div>
      </form>
    </div>
  );
}

function ChannelScreen({ creating }: { creating: boolean }) {
  return (
    <div className="preview-screen">
      <DemoList channel selected="channel" />
      <section className="preview-chat">
        <div className="preview-messages">
          <UserMessage>
            Plan our Copenhagen weekend in March. Find a hotel near the metro and check which
            weekends I’m free.
          </UserMessage>
          <Marker verb="Assigned to" agent="trip" when="11:12 PM" />
          <AuthorMessage agent="trip" lead>
            I’ll lead this. Research Scout, find 3 hotels under €180 a night within a short walk of
            a metro stop. Calendar Keeper, which March weekends are free?
          </AuthorMessage>
          <AuthorMessage agent="cal">
            March 14–15 and 21–22 are free. The 7th has your sister’s birthday dinner, so I left
            that one out.
          </AuthorMessage>
          <AuthorMessage agent="trip" lead>
            Thanks. I’ll pick between the 14th and the 21st once Research Scout has prices for both.
          </AuthorMessage>
          <PreviewFlag>
            Preview with demo agents: Nod doesn’t have channels yet, so nothing here is sent.
          </PreviewFlag>
        </div>
        <Composer
          name="Copenhagen trip"
          above={
            <>
              <div className="preview-stopped">
                <span>
                  <span>Stopped task for Stock Watcher</span>
                  <small>Check flight prices to Copenhagen · You stopped it</small>
                </span>
                <span>
                  <Button variant="secondary" size="sm">
                    Reassign
                  </Button>
                  <Button variant="ghost" size="sm">
                    Cancel task
                  </Button>
                </span>
              </div>
              <div className="preview-activity">
                <Avatar agent="research" size={18} />
                <span>
                  <b>Research Scout</b> is working
                </span>
              </div>
            </>
          }
        />
      </section>
      <ChannelPanel />
      {creating && <NewChannelDialog />}
    </div>
  );
}

function AgentToAgent() {
  const [open, setOpen] = useState(true);
  return (
    <div className="preview-screen">
      <DemoList
        selected="trip"
        overrides={{
          trip: { time: '10:41 PM', preview: 'Waiting for replies · 1 of 2', status: 'working' },
          inbox: { time: '11:06 PM', preview: 'Drafting 2 replies', status: undefined },
        }}
      />
      <section className="preview-chat">
        <div className="preview-messages">
          <UserMessage>Can you ask Calendar Keeper what my day plan looks like?</UserMessage>
          <AgentMessage>
            Calendar Keeper is one of your teammate agents and its job is to plan your day, so I’ll
            send it the question.
          </AgentMessage>
          <Marker verb="Messaged" agent="cal" when="Nov 27, 2026, 10:40 PM" chevron />
          <AgentMessage>
            I sent “What is the day plan?” to Calendar Keeper. Its reply hasn’t arrived yet, and
            I’ll share it when it does.
          </AgentMessage>
          <Marker verb="Update from" agent="cal" when="Nov 27, 2026, 10:41 PM" chevron />
          <AgentMessage>
            Calendar Keeper has no day plan yet. It needs you to send:
            <ul>
              <li>Today’s tasks.</li>
              <li>Any fixed meetings or appointments, with times.</li>
              <li>When your day starts and ends.</li>
            </ul>
            Once you send those, I’ll pass them on and it can build the plan.
          </AgentMessage>
          <PreviewFlag>
            Preview with demo agents: Nod runs one agent for now, so agents can’t message each other
            yet.
          </PreviewFlag>
        </div>
        <Composer
          name="Trip Planner"
          above={
            <section className="preview-tray" aria-label="Waiting for replies">
              <button
                type="button"
                className="preview-tray-head"
                aria-expanded={open}
                onClick={() => setOpen(!open)}
              >
                <LineIcon name="chev" size={14} strokeWidth={2} />
                <span>
                  <b>Waiting for replies</b> <span>· Research Scout is working</span>
                </span>
                <small>1/2</small>
              </button>
              {open && (
                <ol>
                  <li>
                    <span className="preview-done">
                      <LineIcon name="check" size={9} strokeWidth={3.5} />
                    </span>
                    <Avatar agent="cal" size={16} />
                    <span className="preview-tray-text">
                      <b>Calendar Keeper</b>
                      <span>Needs today’s tasks and meetings</span>
                    </span>
                    <span className="preview-tray-state is-done">Replied</span>
                  </li>
                  <li>
                    <span className="preview-spin" aria-hidden="true" />
                    <Avatar agent="research" size={16} />
                    <span className="preview-tray-text">
                      <b>Research Scout</b>
                      <span>Checking today’s market news…</span>
                    </span>
                    <span className="preview-tray-state">Working</span>
                  </li>
                </ol>
              )}
            </section>
          }
        />
      </section>
    </div>
  );
}

const queuedMessages = [
  'Also add a short reply to Priya about the invoice.',
  'And archive the newsletters from this week.',
];

function MessageQueue() {
  const [items, setItems] = useState(queuedMessages);
  const [editing, setEditing] = useState(1);
  return (
    <div className="preview-screen">
      <DemoList selected="inbox" />
      <section className="preview-chat">
        <div className="preview-messages">
          <UserMessage>
            Reply to Lena’s email about the Thursday review. Say Thursday at 2 works for me.
          </UserMessage>
          <AgentMessage>
            I found Lena’s email from this morning. Drafting the reply now…
          </AgentMessage>
          <div className="preview-working">
            <i />
            <i />
            <i />
            Working on it…
          </div>
          <PreviewFlag>
            Preview: Nod sends each message as you write it, so there is no queue to edit yet.
          </PreviewFlag>
        </div>
        <Composer
          name="Inbox Helper"
          above={
            items.length > 0 && (
              <section className="preview-queue" aria-label="Message queue">
                <ol>
                  {items.map((text, index) => (
                    <li key={text}>
                      <LineIcon name="grip" size={15} strokeWidth={2} />
                      <span className="preview-queue-text">
                        {editing === index && <span className="preview-queue-chip">Editing</span>}
                        {text}
                      </span>
                      <span className="preview-queue-actions">
                        <IconButton
                          icon="steer"
                          label={`Steer queued message ${index + 1}`}
                          size={16}
                        />
                        <IconButton
                          icon="send2"
                          label={`Stop the agent and send queued message ${index + 1} now`}
                          size={16}
                        />
                        <IconButton
                          icon="edit"
                          label="Edit message"
                          size={16}
                          onClick={() => setEditing(editing === index ? -1 : index)}
                        />
                        <IconButton
                          icon="trash"
                          label="Delete message"
                          size={16}
                          onClick={() => {
                            setItems(items.filter((_, item) => item !== index));
                            setEditing(
                              editing === index ? -1 : editing > index ? editing - 1 : editing,
                            );
                          }}
                        />
                      </span>
                    </li>
                  ))}
                </ol>
              </section>
            )
          }
        />
      </section>
    </div>
  );
}

const demoToasts: { agent: AgentKey; body: string; action: string; to: string }[] = [
  {
    agent: 'research',
    body: 'Finished working. Found 3 hotels under €180 near a metro stop.',
    action: 'Open',
    to: '/preview/channel',
  },
  {
    agent: 'cal',
    body: 'Needs your approval: Move your 3pm with Lena to Thursday',
    action: 'Review',
    to: '/preview/agent-to-agent',
  },
];

export function PreviewToasts() {
  const [shown, setShown] = useState(demoToasts);
  if (!shown.length) return null;
  return (
    <section className="preview-toasts" aria-label="Notifications from other agents (preview)">
      {shown.map((toast) => (
        <div key={toast.agent} className="preview-toast" role="status">
          <Avatar agent={toast.agent} size={28} />
          <span className="preview-toast-text">
            <strong>{agents[toast.agent].name}</strong>
            <span>{toast.body}</span>
          </span>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setShown(shown.filter((item) => item !== toast));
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

export function PreviewScreen({ path }: { path: string }) {
  if (path === '/preview/queue') return <MessageQueue />;
  if (path === '/agents/new')
    return (
      <div className="preview-screen">
        <DemoList />
        <CreateAgent />
      </div>
    );
  if (path === '/preview/agent-to-agent') return <AgentToAgent />;
  return <ChannelScreen creating={path === '/preview/channel/new'} />;
}
