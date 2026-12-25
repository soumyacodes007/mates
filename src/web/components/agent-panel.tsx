import { memo, useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Button, Notice, Switch } from './ui';
import { openChatSearch } from './agent-list';
import { LineIcon, type LineIconName } from './line-icons';
import { ModelPicker, type ModelTarget } from './models';
import { usePageData } from '../hooks/use-page-data';
import { useModels } from '../hooks/use-models';
import { useSavedField } from '../hooks/use-saved-field';
import { readUiPreference, writeUiPreference } from '../lib/ui-preferences';
import type { AccountTab } from './account-menu';
import type { Schedule } from '../../shared/contracts';
import { areaLabels, memoryAreas, type MemoryArea, type MemoryView } from '../../shared/memory';
import { modelProviderNames, type ModelSelection, type ModelsResponse } from '../../shared/models';
import { errorMessage } from '../lib/api';
import { navigate } from '../lib/navigation';
import { compactWidth, hueBubble } from '../lib/appearance';
import {
  agentFaces,
  botImage,
  cloudComputerAgent,
  deleteAgent,
  memoryPath,
  updateAgent,
  useScopedMemory,
  type AgentProfile,
} from '../lib/agents';

let open = !compactWidth() && readUiPreference('nod.agent-panel') === 'open';
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export type PanelPage = 'main' | 'instructions' | 'backup' | 'memories' | 'skills' | 'color';
const pageTitles: Record<Exclude<PanelPage, 'main'>, string> = {
  instructions: 'Instructions',
  backup: 'Backup models',
  memories: 'Memories',
  skills: 'Skills',
  color: 'Chat color',
};
let panelPage: PanelPage = 'main';
let panelAgent = '';

export function setPanelPage(next: PanelPage) {
  panelPage = next;
  for (const listener of listeners) listener();
}

export function usePanelPage() {
  return useSyncExternalStore(
    subscribe,
    () => panelPage,
    () => 'main' as const,
  );
}

function toggleAgentPanel() {
  open = !open;
  if (!compactWidth()) writeUiPreference('nod.agent-panel', open ? 'open' : 'closed');
  for (const listener of listeners) listener();
}

export function closeCompactPanel() {
  if (open && compactWidth()) toggleAgentPanel();
}

export function useAgentPanelOpen() {
  return useSyncExternalStore(
    subscribe,
    () => open,
    () => false,
  );
}

export function AgentPanelToggle({ label = 'Agent settings' }: { label?: string }) {
  const shown = useAgentPanelOpen();
  return (
    <button
      type="button"
      className={`topbar-button${shown ? ' is-active' : ''}`}
      aria-label={label}
      aria-pressed={shown}
      onClick={toggleAgentPanel}
    >
      <LineIcon name="panel" size={16} />
    </button>
  );
}

export function AgentPanelBar({ label = 'Agent settings' }: { label?: string }) {
  const shown = useAgentPanelOpen();
  const page = usePanelPage();
  if (!shown) return null;
  if (page !== 'main')
    return (
      <div className="agent-panel-bar agent-panel-subhead">
        <button
          type="button"
          className="topbar-button"
          aria-label={`Back to ${label.toLowerCase()}`}
          onClick={() => setPanelPage('main')}
        >
          <LineIcon name="back" size={16} />
        </button>
        <h2>{pageTitles[page]}</h2>
        <button
          type="button"
          className="topbar-button"
          aria-label={`Close ${label.toLowerCase()}`}
          onClick={toggleAgentPanel}
        >
          <LineIcon name="panel" size={14} />
        </button>
      </div>
    );
  return (
    <div className="agent-panel-bar">
      <span className="agent-panel-tab">
        <LineIcon name="gear" size={14} />
        {label}
      </span>
      <button
        type="button"
        className="topbar-button"
        aria-label={`Close ${label.toLowerCase()}`}
        onClick={toggleAgentPanel}
      >
        <LineIcon name="panel" size={14} />
      </button>
    </div>
  );
}

export type PanelRow = {
  icon: LineIconName;
  label: string;
  value?: string;
  trailing?: LineIconName | 'switch';
  checked?: boolean;
  swatch?: string;
  control?: ReactNode;
  onSelect?(): void;
};

export function Section({ title, rows }: { title: string; rows: PanelRow[] }) {
  return (
    <section className="agent-panel-section" aria-label={title}>
      <h3>{title}</h3>
      <div className="agent-panel-group">
        {rows.map((row) =>
          row.control ? (
            <div key={row.label} className="agent-panel-row is-static">
              <span className="agent-panel-row-label">
                <LineIcon name={row.icon} size={14} />
                {row.label}
              </span>
              <span className="agent-panel-row-end">{row.control}</span>
            </div>
          ) : (
            <button
              key={row.label}
              type="button"
              className="agent-panel-row"
              onClick={row.onSelect}
            >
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
                  <span
                    className="switch agent-panel-switch"
                    aria-hidden="true"
                    data-checked={row.checked ? 'true' : undefined}
                  >
                    <span />
                  </span>
                ) : (
                  <LineIcon name={row.trailing ?? 'right'} size={14} />
                )}
              </span>
            </button>
          ),
        )}
      </div>
    </section>
  );
}

export const AgentPanel = memo(function AgentPanel({
  agent,
  onChanged,
  model,
  onSettings,
  onNavigate,
}: {
  agent: AgentProfile;
  onChanged(): void;
  model?: string;
  onSettings(tab: AccountTab): void;
  onNavigate(path: string): void;
}) {
  const shown = useAgentPanelOpen();
  if (!shown) return null;
  return (
    <AgentPanelBody
      agent={agent}
      onChanged={onChanged}
      model={model}
      onSettings={onSettings}
      onNavigate={onNavigate}
    />
  );
});

function shortDate(value: string) {
  const time = Date.parse(value);
  return Number.isNaN(time)
    ? ''
    : new Date(time).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function Subpage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <aside className="agent-panel agent-panel-subpage" aria-label={title}>
      <div className="agent-panel-subbody">{children}</div>
    </aside>
  );
}

const hues = [
  ['Red', 0],
  ['Orange', 28],
  ['Yellow', 48],
  ['Green', 140],
  ['Teal', 180],
  ['Blue', 215],
  ['Violet', 265],
  ['Pink', 330],
] as const;

function hueName(hue: number | undefined) {
  return hues.find(([, value]) => value === hue)?.[0] ?? (hue === undefined ? 'Default' : 'Custom');
}

function describeModel(data: ModelsResponse | null | undefined, choice: ModelSelection | null) {
  const source = data?.connections.find((item) => item.id === choice?.connectionId);
  const model = source?.models.find((item) => item.id === choice?.modelId);
  return model && source
    ? { name: model.name, provider: modelProviderNames[source.provider] }
    : undefined;
}

export function MemoryList({
  path,
  label,
  onSettings,
}: {
  path: string;
  label: string;
  onSettings?(): void;
}) {
  const { memory, add, forget } = useScopedMemory(path);
  const [query, setQuery] = useState('');
  const [adding, setAdding] = useState(false);
  const [area, setArea] = useState<MemoryArea>('about');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async (work: () => Promise<unknown>, failed: string) => {
    setBusy(true);
    setError('');
    try {
      await work();
      return true;
    } catch (cause) {
      setError(`${failed}: ${errorMessage(cause)}`);
      return false;
    } finally {
      setBusy(false);
    }
  };
  const notes = (memory?.notes ?? []).filter((note) =>
    note.text.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()),
  );
  return (
    <>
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
          aria-expanded={adding}
          onClick={() => setAdding(!adding)}
        >
          <LineIcon name="plus" size={14} strokeWidth={2} />
          Add memory
        </Button>
      </div>
      {adding && (
        <form
          className="agent-panel-memory-form"
          onSubmit={(event) => {
            event.preventDefault();
            const value = text.trim();
            if (!value || busy) return;
            void run(() => add(area, value), 'The memory couldn’t be saved').then((ok) => {
              if (!ok) return;
              setText('');
              setAdding(false);
            });
          }}
        >
          <textarea
            className="agent-panel-value agent-panel-description"
            aria-label={`New memory for ${label}`}
            placeholder={`Something ${label} should remember`}
            value={text}
            maxLength={4000}
            autoFocus
            onChange={(event) => setText(event.target.value)}
          />
          <div className="agent-panel-actions">
            <select
              className="agent-panel-select"
              aria-label="Memory topic"
              value={area}
              onChange={(event) => setArea(event.target.value as MemoryArea)}
            >
              {memoryAreas.map((item) => (
                <option key={item} value={item}>
                  {areaLabels[item]}
                </option>
              ))}
            </select>
            <Button type="button" variant="ghost" size="sm" onClick={() => setAdding(false)}>
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={!text.trim() || busy}>
              Save
            </Button>
          </div>
        </form>
      )}
      {error && <Notice>{error}</Notice>}
      {notes.map((note) => (
        <div key={note.path} className="agent-panel-memory">
          <span>{note.text}</span>
          <small>
            {note.learnedFrom ? 'Learned' : note.status === 'stated' ? 'You said' : 'Saved'}{' '}
            {shortDate(note.updated)}
          </small>
          <button
            type="button"
            className="topbar-button agent-panel-mini"
            aria-label={`Forget “${note.text}”`}
            disabled={busy}
            onClick={() => void run(() => forget(note.path), 'The memory couldn’t be forgotten')}
          >
            <LineIcon name="x" size={14} />
          </button>
        </div>
      ))}
      {memory && !notes.length && (
        <p className="agent-panel-note">
          {query.trim() ? 'No memories match.' : 'Nothing saved yet.'}
        </p>
      )}
      {onSettings && (
        <button type="button" className="agent-panel-add" onClick={onSettings}>
          <LineIcon name="book" size={14} />
          Open all memory settings
        </button>
      )}
    </>
  );
}

function AgentPanelBody({
  agent,
  onChanged,
  model,
  onSettings,
  onNavigate,
}: {
  agent: AgentProfile;
  onChanged(): void;
  model?: string;
  onSettings(tab: AccountTab): void;
  onNavigate(path: string): void;
}) {
  const shared = usePageData<MemoryView>('/api/memory').data;
  const own = useScopedMemory(memoryPath({ agent })).memory;
  const schedules = usePageData<Schedule[]>('/api/schedules').data;
  const computerUse = usePageData<{ enabled: boolean }>('/api/computer-use').data;
  const models = useModels().data;
  const page = usePanelPage();
  const setPage = setPanelPage;
  useEffect(() => {
    if (panelAgent === agent.id) return;
    panelAgent = agent.id;
    setPanelPage('main');
  }, [agent.id]);
  const [name, setName] = useSavedField(agent.name);
  const [title, setTitle] = useSavedField(agent.title);
  const [description, setDescription] = useSavedField(agent.description ?? '');
  const [draft, setDraft] = useSavedField(agent.instructions);
  const [faces, setFaces] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [saved, setSaved] = useState('');
  const [error, setError] = useState('');
  const save = async (change: Parameters<typeof updateAgent>[1], note = '') => {
    setError('');
    setSaved('');
    try {
      await updateAgent(agent.id, change);
      setSaved(note);
      onChanged();
      return true;
    } catch (cause) {
      setError(`The change couldn’t be saved: ${errorMessage(cause)}`);
      return false;
    }
  };
  const active = schedules?.filter(
    (schedule) =>
      schedule.enabled && (schedule.agentId ?? (agent.isDefault ? agent.id : null)) === agent.id,
  ).length;
  const back = () => setPage('main');
  const skillsOff = new Set(agent.skillsOff);
  const skills = shared?.skills ?? [];
  const ownModel = describeModel(models, agent.defaultModel);
  const modelTarget: ModelTarget = {
    title: `Model for ${agent.name}`,
    value: ownModel ? agent.defaultModel : null,
    defaults: [{ value: null, label: 'Same as your chat model', model: models?.selection ?? null }],
    save: async (choice) => {
      try {
        await updateAgent(agent.id, { defaultModel: choice && choice !== 'light' ? choice : null });
        onChanged();
        return true;
      } catch (cause) {
        return errorMessage(cause);
      }
    },
  };

  if (page === 'instructions')
    return (
      <Subpage title="Instructions">
        <p className="agent-panel-subtitle">Rules this agent always follows</p>
        <textarea
          className="agent-panel-textarea"
          aria-label="Agent instructions"
          value={draft}
          maxLength={12000}
          onChange={(event) => setDraft(event.target.value)}
        />
        <div className="agent-panel-actions">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setDraft(agent.instructions);
              back();
            }}
          >
            Cancel
          </Button>
          <Button
            size="sm"
            disabled={draft.trim() === agent.instructions}
            onClick={() =>
              void save(
                { instructions: draft.trim() },
                `Saved. ${agent.name} follows these from its next message.`,
              )
            }
          >
            Save
          </Button>
        </div>
        {error && <Notice>{error}</Notice>}
        {saved && <p className="agent-panel-note">{saved}</p>}
      </Subpage>
    );

  if (page === 'backup') {
    const list = agent.backupModels;
    const move = (from: number, to: number) => {
      const next = [...list];
      const [item] = next.splice(from, 1);
      next.splice(to, 0, item!);
      void save({ backupModels: next });
    };
    const addTarget: ModelTarget = {
      title: `Add a backup model for ${agent.name}`,
      value: null,
      defaults: [],
      save: async (choice) => {
        if (!choice || choice === 'light') return 'Choose a model.';
        try {
          await updateAgent(agent.id, { backupModels: [...list, choice] });
          onChanged();
          return true;
        } catch (cause) {
          return errorMessage(cause);
        }
      },
    };
    return (
      <Subpage title="Backup models">
        <p className="agent-panel-subtitle">
          If {agent.name}’s model is busy, unavailable or out of quota, Mates tries these in order.
        </p>
        {list.length > 0 && (
          <ol className="agent-panel-group agent-panel-order-list">
            {list.map((choice, index) => {
              const found = describeModel(models, choice);
              return (
                <li key={`${choice.connectionId}:${choice.modelId}:${index}`}>
                  <span className="agent-panel-order-index">{index + 1}</span>
                  <span className="agent-panel-order-name">
                    <span>{found ? `${found.name} · ${found.provider}` : choice.modelId}</span>
                    {models && !found && <small>Not connected · skipped</small>}
                  </span>
                  <button
                    type="button"
                    className="topbar-button agent-panel-mini"
                    aria-label="Move up"
                    disabled={index === 0}
                    onClick={() => move(index, index - 1)}
                  >
                    <LineIcon name="arrowup" size={14} />
                  </button>
                  <button
                    type="button"
                    className="topbar-button agent-panel-mini"
                    aria-label="Move down"
                    disabled={index === list.length - 1}
                    onClick={() => move(index, index + 1)}
                  >
                    <LineIcon name="arrowdown" size={14} />
                  </button>
                  <button
                    type="button"
                    className="topbar-button agent-panel-mini"
                    aria-label="Remove"
                    onClick={() =>
                      void save({ backupModels: list.filter((_, item) => item !== index) })
                    }
                  >
                    <LineIcon name="x" size={14} />
                  </button>
                </li>
              );
            })}
          </ol>
        )}
        {list.length < 5 && (
          <ModelPicker
            appearance="quiet"
            manageConnections={false}
            target={addTarget}
            label="+ Add backup model"
          />
        )}
        {!list.length && (
          <p className="agent-panel-note">
            With no backups here, {agent.name} uses the backup models in Settings › Models.
          </p>
        )}
        {error && <Notice>{error}</Notice>}
      </Subpage>
    );
  }

  if (page === 'color')
    return (
      <Subpage title="Chat color">
        <p className="agent-panel-subtitle">Color of your messages in {agent.name}’s chat</p>
        <div className="agent-panel-hues" role="group" aria-label="Chat color">
          <button
            type="button"
            aria-label="Default"
            aria-pressed={agent.avatar.hue === undefined}
            style={{ background: 'var(--user-bubble)' }}
            onClick={() => void save({ avatar: { ...agent.avatar, hue: undefined } })}
          />
          {hues.map(([label, hue]) => (
            <button
              key={hue}
              type="button"
              aria-label={label}
              aria-pressed={agent.avatar.hue === hue}
              style={{ background: hueBubble(hue) }}
              onClick={() => void save({ avatar: { ...agent.avatar, hue } })}
            />
          ))}
        </div>
        {error && <Notice>{error}</Notice>}
      </Subpage>
    );

  if (page === 'memories')
    return (
      <Subpage title="Memories">
        {!agent.isDefault && <p className="agent-panel-subtitle">Notes only {agent.name} uses</p>}
        <MemoryList
          path={memoryPath({ agent })}
          label={agent.name}
          onSettings={agent.isDefault ? () => onSettings('Memory') : undefined}
        />
        {!agent.isDefault && (
          <div className="agent-panel-group agent-panel-switch-row">
            <span>Also use your shared memories</span>
            <Switch
              checked={agent.memoryScope !== 'isolated'}
              aria-label="Also use your shared memories"
              onCheckedChange={(checked) =>
                void save({ memoryScope: checked ? 'shared_and_self' : 'isolated' })
              }
            />
          </div>
        )}
        {error && <Notice>{error}</Notice>}
      </Subpage>
    );

  if (page === 'skills')
    return (
      <Subpage title="Skills">
        {skills.length > 0 && (
          <div className="agent-panel-group">
            {skills.map((skill) => (
              <div key={skill.name} className="agent-panel-switch-row agent-panel-skill">
                <span>
                  <span>{skill.name}</span>
                  <small>{skill.description}</small>
                </span>
                <Switch
                  checked={!skillsOff.has(skill.name)}
                  aria-label={`${agent.name} uses ${skill.name}`}
                  onCheckedChange={(checked) =>
                    void save({
                      skillsOff: checked
                        ? agent.skillsOff.filter((item) => item !== skill.name)
                        : [...agent.skillsOff, skill.name],
                    })
                  }
                />
              </div>
            ))}
          </div>
        )}
        {shared && !skills.length && (
          <p className="agent-panel-note">Mates hasn’t learned a skill yet.</p>
        )}
        <div className="agent-panel-actions is-start">
          <Button variant="outline" size="sm" onClick={() => onSettings('Memory')}>
            <LineIcon name="plus" size={14} strokeWidth={2} />
            Add skill
          </Button>
        </div>
        {error && <Notice>{error}</Notice>}
      </Subpage>
    );

  return (
    <aside className="agent-panel" aria-label="Agent settings">
      <button
        type="button"
        className="agent-panel-identity"
        aria-label="Change face"
        aria-expanded={faces}
        onClick={() => setFaces((value) => !value)}
      >
        <img src={botImage(agent.avatar.species, 62)} alt="" width={62} height={62} />
        <span className="agent-panel-edit" aria-hidden="true">
          <LineIcon name="pen" size={11} strokeWidth={2.4} />
        </span>
      </button>
      {faces && (
        <div className="preview-faces agent-panel-faces" role="group" aria-label="Agent face">
          {agentFaces.map((face, index) => (
            <button
              key={face}
              type="button"
              aria-label={`Agent face ${index + 1}`}
              aria-pressed={(agent.avatar.species ?? 'orbkin') === face}
              onClick={() =>
                void save({ avatar: { ...agent.avatar, species: face } }).then(
                  (ok) => ok && setFaces(false),
                )
              }
            >
              <img src={botImage(face, 24)} alt="" width={24} height={24} />
            </button>
          ))}
        </div>
      )}
      <label className="agent-panel-field">
        <span className="agent-panel-label">Name</span>
        <input
          className="agent-panel-value"
          value={name}
          maxLength={80}
          onChange={(event) => setName(event.target.value)}
          onBlur={() => {
            const next = name.trim();
            if (!next) setName(agent.name);
            else if (next !== agent.name) void save({ name: next });
          }}
        />
      </label>
      <label className="agent-panel-field">
        <span className="agent-panel-label">Title</span>
        <input
          className="agent-panel-value"
          value={title}
          maxLength={160}
          placeholder="What this agent does"
          onChange={(event) => setTitle(event.target.value)}
          onBlur={() => {
            const next = title.trim();
            if (next !== agent.title) void save({ title: next });
          }}
        />
      </label>
      <label className="agent-panel-field">
        <span className="agent-panel-label">Description</span>
        <textarea
          className="agent-panel-value agent-panel-description"
          value={description}
          maxLength={500}
          placeholder="What this agent watches for and helps with"
          onChange={(event) => setDescription(event.target.value)}
          onBlur={() => {
            const next = description.trim();
            if (next !== (agent.description ?? '')) void save({ description: next });
          }}
        />
      </label>
      {error && <Notice>{error}</Notice>}
      <Section
        title="Brain"
        rows={[
          agent.isDefault
            ? {
                icon: 'chip',
                label: 'Model',
                value: model,
                trailing: 'chev',
                onSelect: () => onSettings('Models'),
              }
            : {
                icon: 'chip',
                label: 'Model',
                control: (
                  <ModelPicker
                    appearance="quiet"
                    manageConnections={false}
                    target={modelTarget}
                    label={ownModel ? ownModel.name : (model ?? 'Same as your chat model')}
                  />
                ),
              },
          {
            icon: 'swap',
            label: 'Backup models',
            value: agent.backupModels.length
              ? `${agent.backupModels.length} in order`
              : 'From settings',
            onSelect: () => setPage('backup'),
          },
          agent.isDefault
            ? {
                icon: 'palette',
                label: 'Chat color',
                onSelect: () => onSettings('Appearance'),
              }
            : {
                icon: 'palette',
                label: 'Chat color',
                value: hueName(agent.avatar.hue),
                swatch:
                  agent.avatar.hue === undefined
                    ? 'var(--user-bubble)'
                    : hueBubble(agent.avatar.hue),
                onSelect: () => setPage('color'),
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
            value: own ? `${own.notes.length} saved` : undefined,
            onSelect: () => setPage('memories'),
          },
          {
            icon: 'stack',
            label: 'Skills',
            value: shared
              ? `${skills.filter((skill) => !skillsOff.has(skill.name)).length} assigned`
              : undefined,
            onSelect: () => setPage('skills'),
          },
          { icon: 'folder', label: 'Files', onSelect: () => openChatSearch('files') },
        ]}
      />
      <Section
        title="Does"
        rows={[
          {
            icon: 'grid',
            label: 'Apps',
            value: agent.allowedTools ? `${agent.allowedTools.length} allowed` : 'All apps',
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
            onSelect: () => onSettings('Notifications'),
          },
          cloudComputerAgent(agent)
            ? {
                icon: 'monitor' as const,
                label: 'Cloud computer',
                onSelect: () => onNavigate(`/agents/${agent.slug}/computer`),
              }
            : {
                icon: 'cursor' as const,
                label: 'Computer Use',
                trailing: computerUse ? ('switch' as const) : undefined,
                checked: computerUse?.enabled,
                onSelect: () => onSettings('Computer Use'),
              },
          { icon: 'gear', label: 'Advanced', onSelect: () => onSettings('General') },
        ]}
      />
      <div className="agent-panel-group agent-panel-danger">
        <button type="button" onClick={() => onSettings('Privacy & data')}>
          Delete history
        </button>
        {!agent.isDefault && (
          <button
            type="button"
            className="is-destructive"
            onClick={async () => {
              if (!confirmDelete) {
                setConfirmDelete(true);
                return;
              }
              try {
                await deleteAgent(agent.id);
                onChanged();
                navigate('/');
              } catch (cause) {
                setConfirmDelete(false);
                setError(`${agent.name} couldn’t be deleted: ${errorMessage(cause)}`);
              }
            }}
          >
            {confirmDelete ? `Delete ${agent.name} and archive its chat` : 'Delete agent'}
          </button>
        )}
      </div>
    </aside>
  );
}
