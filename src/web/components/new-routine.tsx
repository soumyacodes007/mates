import { type CSSProperties, useEffect, useId, useRef, useState } from 'react';
import { LineIcon } from './line-icons';
import { Button } from './ui';
import { api, errorMessage } from '../lib/api';
import { formatDateTime, useDateFormat } from '../lib/date-format';
import { pageDataCache } from '../lib/page-data-cache';
import { scheduleExpression, scheduleLabel, scheduleRunAt } from '../lib/schedules';
import { schedulesPath } from '../lib/schedule-reconciliation';
import { botImage, useAgents } from '../lib/agents';

type Frequency = 'daily' | 'weekdays' | 'weekly' | 'monthly' | 'once';

const choices: { value: Frequency; label: string }[] = [
  { value: 'daily', label: 'Every day' },
  { value: 'weekdays', label: 'Weekdays' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'monthly', label: 'Monthly' },
  { value: 'once', label: 'Once' },
];

const pad = (value: number) => String(value).padStart(2, '0');

export function NewRoutine({
  day,
  minutes,
  style,
  onClose,
}: {
  day: Date;
  minutes: number;
  style?: CSSProperties;
  onClose(): void;
}) {
  const { agents } = useAgents();
  const main = agents.find((agent) => agent.isDefault);
  const [agentId, setAgentId] = useState('');
  const chosen = agents.find((agent) => agent.id === agentId) ?? main;
  const dateFormat = useDateFormat();
  const titleId = useId();
  const root = useRef<HTMLFormElement>(null);
  const [title, setTitle] = useState('');
  const [prompt, setPrompt] = useState('');
  const [frequency, setFrequency] = useState<Frequency>('daily');
  const [time, setTime] = useState(`${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const date = `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`;
  const timeZone = dateFormat.timeZone;
  const timing = () =>
    frequency === 'once'
      ? { kind: 'once' as const, runAt: scheduleRunAt(date, time, timeZone), timeZone }
      : {
          kind: 'recurring' as const,
          cron: scheduleExpression(
            frequency,
            time,
            frequency === 'weekly' ? String(day.getDay()) : String(day.getDate()),
          ),
          timeZone,
        };
  let summary = '';
  try {
    const value = timing();
    summary =
      value.kind === 'once'
        ? formatDateTime(value.runAt, dateFormat, { weekday: true })
        : scheduleLabel(value.cron, dateFormat);
  } catch {
    summary = '';
  }
  useEffect(() => {
    const close = (event: PointerEvent) => {
      if (!busy && root.current && !root.current.contains(event.target as Node)) onClose();
    };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [busy, onClose]);
  return (
    <form
      ref={root}
      className="new-routine"
      role="dialog"
      aria-labelledby={titleId}
      style={style}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !busy) {
          event.stopPropagation();
          onClose();
        }
      }}
      onSubmit={(event) => {
        event.preventDefault();
        if (busy || !title.trim() || !prompt.trim()) return;
        setError('');
        let body;
        try {
          body = {
            title: title.trim(),
            prompt: prompt.trim(),
            ...timing(),
            ...(chosen && main && chosen.id !== main.id ? { agentId: chosen.id } : {}),
          };
        } catch (cause) {
          setError(errorMessage(cause));
          return;
        }
        setBusy(true);
        void api(schedulesPath, { method: 'POST', body: JSON.stringify(body) })
          .then(async () => {
            await pageDataCache.refresh(schedulesPath, true);
            onClose();
          })
          .catch((cause) => {
            void pageDataCache.refresh(schedulesPath, true);
            setError(`Could not create the routine. ${errorMessage(cause)}`);
          })
          .finally(() => setBusy(false));
      }}
    >
      <div className="new-routine-head">
        <h3 id={titleId}>
          New routine on {day.toLocaleDateString(undefined, { weekday: 'short' })}
        </h3>
        <button type="button" className="new-routine-close" aria-label="Close" onClick={onClose}>
          <LineIcon name="x" size={16} />
        </button>
      </div>
      <label className="new-routine-field">
        <span>Name</span>
        <input
          autoFocus
          value={title}
          maxLength={160}
          required
          disabled={busy}
          placeholder="Morning brief"
          onChange={(event) => setTitle(event.target.value)}
        />
      </label>
      <div className="new-routine-field" role="group" aria-label="When to run">
        <span>When to run</span>
        <div className="new-routine-choices">
          {choices.map((choice) => (
            <button
              key={choice.value}
              type="button"
              aria-pressed={frequency === choice.value}
              disabled={busy}
              onClick={() => setFrequency(choice.value)}
            >
              {choice.label}
            </button>
          ))}
        </div>
        <div className="new-routine-when">
          <input
            type="time"
            aria-label="Time"
            value={time}
            required
            disabled={busy}
            onChange={(event) => setTime(event.target.value)}
          />
          {summary && <output>{summary}</output>}
        </div>
      </div>
      <label className="new-routine-field">
        <span>Agent</span>
        <span className="new-routine-fixed new-routine-select">
          <img src={botImage(chosen?.avatar.species, 18)} alt="" width={18} height={18} />
          <span>{chosen?.name ?? 'Mates'}</span>
          <LineIcon name="chev" size={14} />
          <select
            aria-label="Agent"
            value={chosen?.id ?? ''}
            disabled={busy || agents.length < 2}
            onChange={(event) => setAgentId(event.target.value)}
          >
            {agents.map((agent) => (
              <option key={agent.id} value={agent.id}>
                {agent.name}
              </option>
            ))}
          </select>
        </span>
      </label>
      <label className="new-routine-field">
        <span>Instruction</span>
        <textarea
          value={prompt}
          required
          disabled={busy}
          placeholder="Describe what this agent should do."
          onChange={(event) => setPrompt(event.target.value)}
        />
      </label>
      <div className="new-routine-field">
        <span>Send answers to</span>
        <output className="new-routine-fixed">{chosen?.name ?? 'Mates'} chat</output>
      </div>
      {error && (
        <p className="new-routine-error" role="alert">
          {error}
        </p>
      )}
      <div className="new-routine-actions">
        <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" size="sm" disabled={busy || !title.trim() || !prompt.trim()}>
          {busy ? 'Creating…' : 'Create Routine'}
        </Button>
      </div>
    </form>
  );
}
