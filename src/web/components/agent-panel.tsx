import { memo, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Button, Switch } from './ui';
import { LineIcon, type LineIconName } from './line-icons';
import { usePageData } from '../hooks/use-page-data';
import { readUiPreference, writeUiPreference } from '../lib/ui-preferences';
import type { AccountTab } from './account-menu';
import type { Connection, Schedule } from '../../shared/contracts';
import type { MemoryView } from '../../shared/memory';

let open = readUiPreference('nod.agent-panel') === 'open';
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function toggleAgentPanel() {
  open = !open;
  writeUiPreference('nod.agent-panel', open ? 'open' : 'closed');
  for (const listener of listeners) listener();
}

function useAgentPanelOpen() {
  return useSyncExternalStore(
    subscribe,
    () => open,
    () => false,
  );
}

export function AgentPanelToggle() {
  const shown = useAgentPanelOpen();
  return (
    <button
      type="button"
      className={`topbar-button${shown ? ' is-active' : ''}`}
      aria-label="Agent settings"
      aria-pressed={shown}
      onClick={toggleAgentPanel}
    >
      <LineIcon name="panel" size={16} />
    </button>
  );
}

export function AgentPanelBar() {
  const shown = useAgentPanelOpen();
  if (!shown) return null;
  return (
    <div className="agent-panel-bar">
      <span className="agent-panel-tab">
        <LineIcon name="gear" size={14} />
        Agent settings
      </span>
      <button type="button" className="topbar-button" aria-label="Add pane" title="Preview">
        <LineIcon name="plus" size={14} />
      </button>
      <button type="button" className="topbar-button" aria-label="Maximize" title="Preview">
        <LineIcon name="expand" size={14} />
      </button>
      <button
        type="button"
        className="topbar-button"
        aria-label="Close agent settings"
        onClick={toggleAgentPanel}
      >
        <LineIcon name="panel" size={14} />
      </button>
    </div>
  );
}

type PanelRow = {
  icon: LineIconName;
  label: string;
  value?: string;
  trailing?: LineIconName | 'switch';
  swatch?: string;
  onSelect(): void;
};

function Section({ title, rows }: { title: string; rows: PanelRow[] }) {
  return (
    <section className="agent-panel-section" aria-label={title}>
      <h3>{title}</h3>
      <div className="agent-panel-group">
        {rows.map((row) => (
          <button key={row.label} type="button" className="agent-panel-row" onClick={row.onSelect}>
            <span className="agent-panel-row-label">
              <LineIcon name={row.icon} size={14} />
              {row.label}
            </span>
            <span className="agent-panel-row-end">
              {row.value && <span className="agent-panel-row-value">{row.value}</span>}
              {row.swatch && (
                <span className="agent-panel-swatch" style={{ background: row.swatch }} />
              )}
              {row.trailing === 'switch' ? (
                <span className="switch agent-panel-switch" aria-hidden="true">
                  <span />
                </span>
              ) : (
                <LineIcon name={row.trailing ?? 'right'} size={14} />
              )}
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}

export const AgentPanel = memo(function AgentPanel({
  model,
  onSettings,
  onNavigate,
}: {
  model?: string;
  onSettings(tab: AccountTab): void;
  onNavigate(path: string): void;
}) {
  const shown = useAgentPanelOpen();
  if (!shown) return null;
  return <AgentPanelBody model={model} onSettings={onSettings} onNavigate={onNavigate} />;
});

type PanelPage = 'main' | 'instructions' | 'backup' | 'memories' | 'skills';

function shortDate(value: string) {
  const time = Date.parse(value);
  return Number.isNaN(time)
    ? ''
    : new Date(time).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function PanelToggle({ label, initial }: { label: string; initial: boolean }) {
  const [checked, setChecked] = useState(initial);
  return <Switch checked={checked} aria-label={label} onCheckedChange={setChecked} />;
}

function Subpage({
  title,
  onBack,
  children,
}: {
  title: string;
  onBack(): void;
  children: ReactNode;
}) {
  return (
    <aside className="agent-panel agent-panel-subpage" aria-label={title}>
      <div className="agent-panel-subhead">
        <button
          type="button"
          className="topbar-button"
          aria-label="Back to agent settings"
          onClick={onBack}
        >
          <LineIcon name="back" size={16} />
        </button>
        <h2>{title}</h2>
        <button
          type="button"
          className="topbar-button"
          aria-label="Close agent settings"
          onClick={toggleAgentPanel}
        >
          <LineIcon name="panel" size={14} />
        </button>
      </div>
      <div className="agent-panel-subbody">{children}</div>
    </aside>
  );
}

const previewNote = 'Preview: not connected to Nod yet, so changes here are not saved.';

function AgentPanelBody({
  model,
  onSettings,
  onNavigate,
}: {
  model?: string;
  onSettings(tab: AccountTab): void;
  onNavigate(path: string): void;
}) {
  const memory = usePageData<MemoryView>('/api/memory').data;
  const apps = usePageData<Connection[]>('/api/apps').data;
  const schedules = usePageData<Schedule[]>('/api/schedules').data;
  const [page, setPage] = useState<PanelPage>('main');
  const [title, setTitle] = useState('Your personal assistant');
  const [description, setDescription] = useState(
    'Reads my mail and calendar, drafts replies and keeps follow-ups from slipping.',
  );
  const [instructions, setInstructions] = useState(
    'Write replies in my voice: short, friendly, no exclamation marks.\nNever send an email without showing me the draft.\nSummarize long threads in three bullets.\nRemind me about follow-ups after 3 days.',
  );
  const [draft, setDraft] = useState(instructions);
  const [query, setQuery] = useState('');
  const connected = apps?.filter((app) => app.status === 'connected').length;
  const active = schedules?.filter((schedule) => schedule.enabled).length;
  const back = () => setPage('main');

  if (page === 'instructions')
    return (
      <Subpage title="Instructions" onBack={back}>
        <p className="agent-panel-subtitle">Rules this agent always follows</p>
        <textarea
          className="agent-panel-textarea"
          aria-label="Agent instructions"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
        />
        <div className="agent-panel-actions">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setDraft(instructions);
              back();
            }}
          >
            Cancel
          </Button>
          <Button
            size="sm"
            onClick={() => {
              setInstructions(draft);
              back();
            }}
          >
            Save
          </Button>
        </div>
        <p className="agent-panel-note">{previewNote}</p>
      </Subpage>
    );

  if (page === 'backup')
    return (
      <Subpage title="Backup models" onBack={back}>
        <div className="agent-panel-group agent-panel-switch-row">
          <span>Ask before switching</span>
          <PanelToggle label="Ask before switching" initial />
        </div>
        <h3 className="agent-panel-subtitle agent-panel-order">Order</h3>
        <ol className="agent-panel-group agent-panel-order-list">
          {[
            ['GPT-5.5 · OpenAI', ''],
            ['Claude Haiku 5.5 · Anthropic', 'Usage limit reached · skipped'],
          ].map(([name, note], index) => (
            <li key={name}>
              <span className="agent-panel-order-index">{index + 1}</span>
              <span className="agent-panel-order-name">
                <span>{name}</span>
                {note && <small>{note}</small>}
              </span>
              {(['arrowup', 'arrowdown', 'x'] as const).map((icon) => (
                <button
                  key={icon}
                  type="button"
                  className="topbar-button agent-panel-mini"
                  aria-label={
                    icon === 'x' ? 'Remove' : icon === 'arrowup' ? 'Move up' : 'Move down'
                  }
                >
                  <LineIcon name={icon} size={14} />
                </button>
              ))}
            </li>
          ))}
        </ol>
        <button type="button" className="agent-panel-add">
          <LineIcon name="plus" size={16} strokeWidth={2} />
          Add backup model
        </button>
        <p className="agent-panel-note">{previewNote}</p>
      </Subpage>
    );

  if (page === 'memories') {
    const notes = (memory?.notes ?? []).filter((note) =>
      note.text.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()),
    );
    return (
      <Subpage title="Memories" onBack={back}>
        <div className="agent-panel-search-row">
          <label className="agent-panel-search">
            <LineIcon name="search" size={14} strokeWidth={2} />
            <input
              placeholder="Search memories"
              aria-label="Search memories"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
          <Button
            size="sm"
            variant="secondary"
            className="agent-panel-accent"
            onClick={() => onSettings('Memory')}
          >
            <LineIcon name="plus" size={14} strokeWidth={2} />
            Add memory
          </Button>
        </div>
        {notes.map((note) => (
          <div key={note.path} className="agent-panel-memory">
            <span>{note.text}</span>
            <small>
              {note.learnedFrom ? 'Learned' : 'Saved'} {shortDate(note.updated)}
            </small>
          </div>
        ))}
        {memory && !notes.length && (
          <p className="agent-panel-note">
            {query.trim() ? 'No memories match.' : 'Nothing saved yet.'}
          </p>
        )}
      </Subpage>
    );
  }

  if (page === 'skills')
    return (
      <Subpage title="Skills" onBack={back}>
        {memory && memory.skills.length > 0 && (
          <div className="agent-panel-group">
            {memory.skills.map((skill) => (
              <div key={skill.name} className="agent-panel-switch-row agent-panel-skill">
                <span>
                  <span>{skill.name}</span>
                  <small>{skill.description}</small>
                </span>
                <PanelToggle label={skill.name} initial />
              </div>
            ))}
          </div>
        )}
        {memory && !memory.skills.length && (
          <p className="agent-panel-note">Nod hasn’t learned a skill yet.</p>
        )}
        <div className="agent-panel-actions is-start">
          <Button variant="outline" size="sm" onClick={() => onSettings('Memory')}>
            <LineIcon name="plus" size={14} strokeWidth={2} />
            Add skill
          </Button>
          <Button variant="ghost" size="sm">
            Add from marketplace
          </Button>
        </div>
        <p className="agent-panel-note">
          Preview: skill switches and the marketplace are not connected to Nod yet.
        </p>
      </Subpage>
    );

  return (
    <aside className="agent-panel" aria-label="Agent settings">
      <div className="agent-panel-identity">
        <img src="/bots/orbkin-62.png" alt="" width={62} height={62} />
        <span className="agent-panel-edit" aria-hidden="true">
          <LineIcon name="pen" size={11} strokeWidth={2.4} />
        </span>
      </div>
      <label className="agent-panel-field">
        <span className="agent-panel-label">Name</span>
        <input className="agent-panel-value" value="Nod" readOnly />
      </label>
      <label className="agent-panel-field">
        <span className="agent-panel-label">Title</span>
        <input
          className="agent-panel-value"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
        />
      </label>
      <label className="agent-panel-field">
        <span className="agent-panel-label">Description</span>
        <textarea
          className="agent-panel-value agent-panel-description"
          value={description}
          onChange={(event) => setDescription(event.target.value)}
        />
      </label>
      <Section
        title="Brain"
        rows={[
          {
            icon: 'chip',
            label: 'Model',
            value: model,
            trailing: 'chev',
            onSelect: () => onSettings('Models'),
          },
          {
            icon: 'swap',
            label: 'Backup models',
            value: 'Ask first',
            onSelect: () => setPage('backup'),
          },
          {
            icon: 'palette',
            label: 'Chat color',
            value: '#FF91AC',
            swatch: '#ff91ac',
            onSelect: () => onSettings('Appearance'),
          },
        ]}
      />
      <Section
        title="Knows"
        rows={[
          { icon: 'file', label: 'Instructions', onSelect: () => setPage('instructions') },
          {
            icon: 'book',
            label: 'Memories',
            value: memory ? `${memory.notes.length} saved` : undefined,
            onSelect: () => setPage('memories'),
          },
          {
            icon: 'stack',
            label: 'Skills',
            value: memory ? `${memory.skills.length} learned` : undefined,
            onSelect: () => setPage('skills'),
          },
          { icon: 'table', label: 'Tables', value: '1', onSelect: () => onNavigate('/tasks') },
          { icon: 'folder', label: 'Files', onSelect: () => onSettings('Privacy & data') },
        ]}
      />
      <Section
        title="Does"
        rows={[
          {
            icon: 'grid',
            label: 'Apps',
            value: connected === undefined ? undefined : `${connected} connected`,
            onSelect: () => onNavigate('/apps'),
          },
          {
            icon: 'cal',
            label: 'Routines',
            value: active === undefined ? undefined : String(active),
            onSelect: () => onNavigate('/tasks'),
          },
          { icon: 'chart', label: 'Usage', onSelect: () => onNavigate('/usage') },
        ]}
      />
      <Section
        title="Rules"
        rows={[
          {
            icon: 'shield',
            label: 'Permissions',
            onSelect: () => onSettings('Limits & rules'),
          },
          {
            icon: 'bell',
            label: 'Notify me',
            value: 'Needs me',
            trailing: 'chev',
            onSelect: () => onSettings('Notifications'),
          },
          {
            icon: 'cursor',
            label: 'Computer Use',
            trailing: 'switch',
            onSelect: () => onSettings('Computer use'),
          },
          { icon: 'gear', label: 'Advanced', onSelect: () => onSettings('General') },
        ]}
      />
      <div className="agent-panel-group agent-panel-danger">
        <button type="button" onClick={() => onSettings('Privacy & data')}>
          Delete history
        </button>
        <button
          type="button"
          className="is-destructive"
          onClick={() => onSettings('Privacy & data')}
        >
          Delete agent
        </button>
      </div>
    </aside>
  );
}
