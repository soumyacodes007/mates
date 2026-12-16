import { useCallback, useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  CalendarClock,
  ChevronRight,
  Download,
  LoaderCircle,
  MessageCircle,
  ScanSearch,
  Undo2,
  Zap,
} from '../components/icons';
import {
  becauseText,
  type TrustEntry,
  type TrustOutside,
  type TrustPage,
  type TrustSource,
  type TrustStep,
  type TrustView,
  trustStepPage as stepPage,
} from '../../shared/trust';
import { modelSource, type ModelsResponse } from '../../shared/models';
import type {
  VaultActivity,
  VaultActivityEntry,
  VaultListEntry,
  VaultSession,
} from '../../shared/contracts';
import { usePageData } from '../hooks/use-page-data';
import { api, errorMessage } from '../lib/api';
import { navigate } from '../lib/navigation';
import {
  dayKey,
  formatDateTime,
  formatDayLabel,
  formatNumber,
  formatTime,
  useBrowserDateFormat,
  useDateFormat,
  type DateFormat,
} from '../lib/date-format';
import { PageTitle } from '../components/page-title';
import { Tabs } from '../components/tabs';
import { LineIcon } from '../components/line-icons';
import { StatementValue } from '../components/statement-value';
import { Button, Input, Loading, Notice } from '../components/ui';
import { VaultUse } from '../components/vault-activity';
import { money } from '../lib/money';
import { vaultItems } from './vault';
import { WorkspaceCommandDialog, WorkspaceCommandLine } from '../components/workspace-command';
import { ActionMenu, ActionMenuItem } from '../components/action-menu';
import { botImage, useAgents } from '../lib/agents';
import {
  backgroundUsageKey,
  usagePeriods,
  type UsageAmount,
  type UsagePeriod,
  type UsagePeriodView,
} from '../../shared/usage';

const day = 86_400_000;
const sources: Record<TrustSource, { icon: typeof Zap; label: string }> = {
  chat: { icon: MessageCircle, label: '' },
  task: { icon: MessageCircle, label: 'Task' },
  started: { icon: ScanSearch, label: 'Task Mates started' },
  schedule: { icon: CalendarClock, label: 'Schedule' },
  event: { icon: Zap, label: '' },
  check: { icon: ScanSearch, label: 'Activity check' },
  resume: { icon: Undo2, label: '' },
};

const outsideNames: Record<TrustOutside['kind'], string> = {
  email: 'email checks',
  memory: 'memory upkeep',
  style: 'writing style',
  ideas: 'task and schedule ideas',
  other: 'other work',
};

function date(ms: number, format: DateFormat) {
  return new Date(ms).toLocaleDateString(format.locale, {
    day: 'numeric',
    month: 'long',
    timeZone: format.timeZone,
  });
}

function saveLimits(body: { monthlyUsd?: number | null; preparationUsd?: number }) {
  return api('/api/trust/limit', { method: 'PUT', body: JSON.stringify(body) });
}

type ChartUnit = 'usd' | 'tokens';
type ChartColumn = { label: string; parts: Array<{ key: string; rank?: number; value: number }> };

function compact(value: number) {
  return formatNumber(value, { notation: 'compact', maximumSignificantDigits: 3 });
}

function amount(value: number, unit: ChartUnit) {
  return unit === 'usd' ? money(value) : `${compact(value)} tokens`;
}

function tickLabel(value: number, step: number, unit: ChartUnit) {
  if (unit === 'tokens') return compact(value);
  let digits = 2;
  while (digits < 6 && Math.abs(Number(step.toFixed(digits)) - step) > step / 1000) digits += 1;
  return `$${value.toFixed(digits)}`;
}

function chartTop(max: number) {
  if (max <= 0) return 1;
  const raw = max / 4;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((factor) => factor * power).find((value) => value >= raw)!;
  return step * 4;
}

const columnTotal = (column: ChartColumn | undefined) =>
  column?.parts.reduce((sum, part) => sum + part.value, 0) ?? 0;

function Chart({
  columns,
  count,
  selected,
  unit,
  label,
  onSelect,
}: {
  columns: ChartColumn[];
  count: number;
  selected: number;
  unit: ChartUnit;
  label: string;
  onSelect(index: number): void;
}) {
  const current = Math.max(0, Math.min(selected, count - 1));
  const totals = columns.map(columnTotal);
  const top = chartTop(Math.max(...totals.slice(0, count), 0));
  const ticks = [0, 1, 2, 3, 4].map((step) => (top / 4) * step);
  const labels = [
    ...new Set(
      Array.from({ length: 6 }, (_, index) => Math.round((index * (columns.length - 1)) / 5)),
    ),
  ];
  const cumulative = totals.slice(0, current + 1).reduce((sum, value) => sum + value, 0);
  function pick(event: React.MouseEvent<HTMLDivElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    onSelect(
      Math.max(
        0,
        Math.min(
          count - 1,
          Math.floor(((event.clientX - rect.left) / rect.width) * columns.length),
        ),
      ),
    );
  }
  return (
    <div className="usage-bars">
      <div className="usage-bars-axis" aria-hidden="true">
        {ticks.map((value) => (
          <span key={value} style={{ bottom: `calc(${(value / top) * 100}% - 8px)` }}>
            {tickLabel(value, top / 4, unit)}
          </span>
        ))}
      </div>
      <div
        className="usage-bars-plot"
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={1}
        aria-valuemax={count}
        aria-valuenow={current + 1}
        aria-valuetext={`${columns[current]?.label ?? ''}: ${amount(totals[current] ?? 0, unit)}, ${amount(cumulative, unit)} total`}
        onPointerMove={pick}
        onClick={pick}
        onKeyDown={(event) => {
          if (
            !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)
          )
            return;
          event.preventDefault();
          onSelect(
            event.key === 'Home'
              ? 0
              : event.key === 'End'
                ? count - 1
                : Math.max(
                    0,
                    Math.min(
                      count - 1,
                      current + (['ArrowRight', 'ArrowUp'].includes(event.key) ? 1 : -1),
                    ),
                  ),
          );
        }}
      >
        {ticks.map((value) => (
          <span
            key={value}
            className="usage-bars-line"
            style={{ bottom: `${(value / top) * 100}%` }}
          />
        ))}
        <div className="usage-bars-columns">
          {columns.map((column, index) => (
            <span key={index} className="usage-bars-column">
              {index < count &&
                column.parts
                  .filter((part) => part.value > 0)
                  .map((part) => (
                    <span
                      key={part.key}
                      className="usage-bars-bar"
                      data-rank={part.rank}
                      data-selected={index === current || undefined}
                      style={{ height: `${(part.value / top) * 100}%` }}
                    />
                  ))}
            </span>
          ))}
        </div>
      </div>
      <span />
      <div className="usage-bars-dates" aria-hidden="true">
        {labels.map((index) => (
          <span key={index}>{columns[index]?.label}</span>
        ))}
      </div>
    </div>
  );
}

function ChartReadout({
  columns,
  count,
  selected,
  unit,
  date: label,
}: {
  columns: ChartColumn[];
  count: number;
  selected: number;
  unit: ChartUnit;
  date(index: number): string;
}) {
  const current = Math.max(0, Math.min(selected, count - 1));
  const cumulative = columns
    .slice(0, current + 1)
    .reduce((sum, column) => sum + columnTotal(column), 0);
  return (
    <p className="usage-chart-summary" aria-live="polite">
      <span>{label(current)}</span>
      <strong>
        {amount(columnTotal(columns[current]), unit)} <small>that day</small>
      </strong>
      <span>{amount(cumulative, unit)} total</span>
    </p>
  );
}

function useMonthColumns(month: TrustView['month']) {
  const format = useDateFormat();
  const count = Math.max(1, Math.min(month.daily.length, Math.ceil(month.elapsedDays)));
  const firstDay = Date.parse(dayKey(month.start, format));
  const columns = Array.from({ length: month.days }, (_, index) => ({
    label: new Date(firstDay + index * day).toLocaleDateString(format.locale, {
      month: 'short',
      day: 'numeric',
      timeZone: 'UTC',
    }),
    parts: [{ key: 'spent', value: month.daily[index] ?? 0 }],
  }));
  return {
    columns,
    count,
    date: (index: number) => date(firstDay + index * day, { ...format, timeZone: 'UTC' }),
  };
}

function Month({ view }: { view: TrustView }) {
  const format = useDateFormat();
  const [selected, setSelected] = useState(Number.POSITIVE_INFINITY);
  const { month, limit } = view;
  const series = useMonthColumns(month);
  const pace = month.spentUsd / Math.max(month.elapsedDays, 1);
  const crossing =
    limit && !limit.reached && month.forecastUsd > limit.monthlyUsd && pace > 0
      ? date(
          Date.parse(month.start) +
            (month.elapsedDays + (limit.monthlyUsd - month.spentUsd) / pace) * day,
          format,
        )
      : undefined;
  const notes = [
    month.planUsd > 0 &&
      `Your ChatGPT plan covered about ${money(month.planUsd)}${month.spentUsd > 0 ? ' more' : ''} at API prices.`,
    month.unpriced && 'Some usage has no price in Mates, such as a local or free model.',
    month.backgroundUsd > 0 &&
      `${money(month.backgroundUsd)} was background work: source checks, schedules and tasks Mates started.`,
    month.outside.length > 0 &&
      `Of that, ${month.outside.map((item) => `${outsideNames[item.kind]} ${money(item.costUsd)}`).join(', ')} ran outside a check or task.`,
  ].filter((note): note is string => Boolean(note));
  const chart = month.spentUsd > 0 || !notes.length;
  const Note = chart ? 'small' : 'span';
  return (
    <div className="usage-month" data-analytics-private>
      {month.spentUsd > 0 && (
        <span className={crossing ? 'is-over' : undefined}>
          On track for {money(month.forecastUsd)}
          {crossing && `, reaching your limit around ${crossing}`}
        </span>
      )}
      {chart && (
        <>
          <ChartReadout {...series} selected={selected} unit="usd" />
          <Chart
            {...series}
            selected={selected}
            unit="usd"
            label="Daily spending this month"
            onSelect={setSelected}
          />
        </>
      )}
      {notes.map((note) => (
        <Note key={note}>{note}</Note>
      ))}
    </div>
  );
}

function MonthlyLimit({
  view,
  resets,
  onSaved,
  preparation = false,
}: {
  view: TrustView;
  preparation?: boolean;
  resets: string;
  onSaved(): void;
}) {
  const [draft, setDraft] = useState(
    String(preparation ? (view.preparation?.monthlyUsd ?? 5) : (view.limit?.monthlyUsd ?? '')),
  );
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function save(monthlyUsd: number | null) {
    setBusy(true);
    setError('');
    try {
      await saveLimits(preparation ? { preparationUsd: monthlyUsd! } : { monthlyUsd });
      onSaved();
    } catch (cause) {
      setError(errorMessage(cause));
      setBusy(false);
    }
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    const value = Number(draft);
    if (Number.isFinite(value) && value >= 1) void save(value);
    else setError('Enter a limit of at least $1.');
  }
  return (
    <form className="usage-limit-form" onSubmit={submit}>
      <label className="usage-limit-input">
        <span aria-hidden="true">$</span>
        <Input
          type="number"
          inputMode="decimal"
          min={1}
          step={0.01}
          value={draft}
          autoFocus
          aria-label={
            preparation
              ? 'Monthly preparation allowance in US dollars'
              : 'Monthly limit in US dollars'
          }
          onChange={(event) => setDraft(event.target.value)}
        />
      </label>
      <Button size="sm" type="submit" disabled={busy || !draft}>
        Save
      </Button>
      {view.limit && !preparation && (
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={busy}
          onClick={() => void save(null)}
        >
          Remove
        </Button>
      )}
      <small>
        {preparation
          ? 'At the allowance, automatic preparation pauses'
          : 'At the limit, new requests pause'}{' '}
        until {resets}.
        {!preparation &&
          (view.month.planUsd > 0 || view.month.unpriced) &&
          ' Only paid usage counts.'}
      </small>
      {error && <Notice>{error}</Notice>}
    </form>
  );
}

function UsageSummary({
  view,
  plan,
  onSaved,
}: {
  view: TrustView;
  plan?: string;
  onSaved(): void;
}) {
  const format = useDateFormat();
  const { month, limit } = view;
  const name = new Date(month.start).toLocaleDateString(format.locale, {
    month: 'long',
    timeZone: format.timeZone,
  });
  const resets = date(Date.parse(month.start) + month.days * day + day / 2, format);
  const planNote = month.planUsd > 0 ? ' beyond your ChatGPT plan' : '';
  const limitForm = (close: () => void) => (
    <MonthlyLimit
      view={view}
      resets={resets}
      onSaved={() => {
        close();
        onSaved();
      }}
    />
  );
  const preparationLimit = view.preparation && (
    <p className="usage-sentence">
      Automatic preparation has used {money(view.preparation.spentUsd)} of{' '}
      <StatementValue
        text={money(view.preparation.monthlyUsd)}
        label="Monthly preparation allowance"
      >
        {(close) => (
          <MonthlyLimit
            view={view}
            resets={resets}
            preparation
            onSaved={() => {
              close();
              onSaved();
            }}
          />
        )}
      </StatementValue>{' '}
      this month{view.preparation.reached ? ' and is paused' : ''}.
      {Boolean(view.preparation.reservedUsd) &&
        ` ${money(view.preparation.reservedUsd!)} is held for requests without a final cost.`}
    </p>
  );
  if (plan)
    return (
      <div className="usage-overview">
        <p className="statement-summary usage-sentence">
          Your usage comes from your <strong>{plan}</strong>.
        </p>
        {preparationLimit}
        {limit?.reached && (
          <Notice kind="info">
            An existing API spending limit is pausing new requests. You can review it with an API
            model selected.
          </Notice>
        )}
      </div>
    );
  return (
    <div className="usage-overview">
      {preparationLimit}
      <p className="statement-summary usage-sentence">
        Your usage is{' '}
        <StatementValue
          text={limit || month.spentUsd > 0 ? money(month.spentUsd) : 'nothing'}
          label={`API spending in ${name}`}
        >
          {() => <Month view={view} />}
        </StatementValue>
        {limit ? (
          <>
            {' '}
            of{' '}
            <StatementValue text={money(limit.monthlyUsd)} label="Monthly limit">
              {limitForm}
            </StatementValue>
            {planNote} in {name}
          </>
        ) : (
          <>
            {planNote} in {name}, with{' '}
            <StatementValue text="no monthly limit" label="Monthly limit">
              {limitForm}
            </StatementValue>
          </>
        )}
        .
      </p>
      {month.planUsage && (
        <p className="usage-plan-note">Plan usage this month is separate from API spending.</p>
      )}
      {limit?.reached && (
        <Notice kind="info">
          Limit reached. New chat and background requests pause until {resets}. Running turns can
          finish. Raise your limit to resume.
        </Notice>
      )}
    </div>
  );
}

type StepPage = { steps: TrustStep[]; total: number };
const stepHeight = 26;
const stepOverscan = 30;

function StepLine({
  step,
  showCosts,
  format,
  onCommand,
}: {
  step: TrustStep;
  showCosts: boolean;
  format: DateFormat;
  onCommand(id: string): void;
}) {
  const text = [step.title, step.detail, step.because && becauseText(step.because)]
    .filter(Boolean)
    .join(' · ');
  return (
    <>
      <time dateTime={step.at}>{formatTime(step.at, format, { seconds: true })}</time>
      {step.command ? (
        <WorkspaceCommandLine command={step.command} onOpen={() => onCommand(step.command!.id)} />
      ) : (
        <span className="usage-log-text" title={text}>
          <b>{step.title}</b>
          {step.detail && <span> · {step.detail}</span>}
          {step.because && <small> · {becauseText(step.because)}</small>}
        </span>
      )}
      {showCosts && step.costUsd !== undefined && (
        <span className="usage-log-cost">{money(step.costUsd)}</span>
      )}
    </>
  );
}

function TrustLog({
  entry,
  showCosts,
  format,
}: {
  entry: TrustEntry;
  showCosts: boolean;
  format: DateFormat;
}) {
  const path = `/api/trust/entries/${entry.id}/steps`;
  const first = usePageData<StepPage>(path);
  const total = first.data?.total ?? 0;
  const [pages, setPages] = useState<Map<number, TrustStep[]>>(() => new Map());
  const [range, setRange] = useState<[number, number]>([0, stepOverscan * 2]);
  const [error, setError] = useState('');
  const [commandId, setCommandId] = useState<string | null>(null);
  const loading = useRef(new Map<number, AbortController>());
  const list = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const pending = loading.current;
    for (const controller of pending.values()) controller.abort();
    pending.clear();
    setPages((current) => (current.size ? new Map() : current));
    return () => {
      for (const controller of pending.values()) controller.abort();
      pending.clear();
    };
  }, [first.data]);
  useEffect(() => {
    const target = list.current;
    if (!target || !total) return;
    const scroller = target.closest<HTMLElement>('.main-workspace');
    let frame = 0;
    const measure = () => {
      frame = 0;
      const box = target.getBoundingClientRect();
      const view = scroller?.getBoundingClientRect() ?? { top: 0, bottom: window.innerHeight };
      const start = Math.min(
        total,
        Math.max(0, Math.floor((view.top - box.top) / stepHeight) - stepOverscan),
      );
      const end = Math.min(total, Math.ceil((view.bottom - box.top) / stepHeight) + stepOverscan);
      setRange((current) =>
        current[0] === start && current[1] === end ? current : [start, Math.max(start, end)],
      );
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(measure);
    };
    measure();
    const source = scroller ?? window;
    source.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    return () => {
      cancelAnimationFrame(frame);
      source.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
    };
  }, [total]);
  useEffect(() => {
    if (!total || error) return;
    const from = Math.floor(range[0] / stepPage);
    const to = Math.floor(Math.max(range[1] - 1, 0) / stepPage);
    for (let page = Math.max(from, 1); page <= to; page++) {
      if (pages.has(page) || loading.current.has(page)) continue;
      const controller = new AbortController();
      loading.current.set(page, controller);
      api<StepPage>(`${path}?offset=${page * stepPage}`, { signal: controller.signal })
        .then(
          (result) => {
            if (!controller.signal.aborted)
              setPages((current) => new Map(current).set(page, result.steps));
          },
          (cause) => {
            if (!controller.signal.aborted) setError(errorMessage(cause));
          },
        )
        .finally(() => {
          if (loading.current.get(page) === controller) loading.current.delete(page);
        });
    }
  }, [error, first.data, pages, path, range, total]);
  const stepAt = (index: number) =>
    index < stepPage
      ? first.data?.steps[index]
      : pages.get(Math.floor(index / stepPage))?.[index % stepPage];
  return (
    <div className="usage-log" id={`usage-log-${entry.id}`}>
      {first.error ? (
        <Notice>{first.error}</Notice>
      ) : !first.data ? (
        <Loading label="Opening the log…" />
      ) : !total ? (
        <p className="statement-empty">No steps were recorded for this request.</p>
      ) : (
        <ol ref={list} className="usage-log-rows" style={{ height: total * stepHeight }}>
          {Array.from(
            { length: Math.max(0, Math.min(range[1], total) - range[0]) },
            (_, offset) => {
              const index = range[0] + offset;
              const step = stepAt(index);
              return (
                <li
                  key={index}
                  aria-setsize={total}
                  aria-posinset={index + 1}
                  style={{ transform: `translateY(${index * stepHeight}px)` }}
                  data-kind={step?.kind}
                  data-helper={step?.helper ? 'true' : undefined}
                  className={step?.failed ? 'is-failed' : undefined}
                >
                  {step ? (
                    <StepLine
                      step={step}
                      showCosts={showCosts}
                      format={format}
                      onCommand={setCommandId}
                    />
                  ) : (
                    <span className="usage-log-pending" aria-label="Loading" />
                  )}
                </li>
              );
            },
          )}
        </ol>
      )}
      {error && (
        <Notice>
          {error}{' '}
          <button type="button" onClick={() => setError('')}>
            Try again
          </button>
        </Notice>
      )}
      {entry.messageId && (
        <button
          type="button"
          className="usage-log-link"
          onClick={() =>
            window.dispatchEvent(
              new CustomEvent('nod:focus-message', { detail: { messageId: entry.messageId } }),
            )
          }
        >
          Show in chat
        </button>
      )}
      {commandId && <WorkspaceCommandDialog id={commandId} onClose={() => setCommandId(null)} />}
    </div>
  );
}

function TrustRow({
  entry,
  showCosts,
  format,
}: {
  entry: TrustEntry;
  showCosts: boolean;
  format: DateFormat;
}) {
  const [open, setOpen] = useState(false);
  const { icon: Icon, label } = sources[entry.source];
  const changes = [
    ...new Set(entry.actions.filter((action) => !action.read).map((action) => action.label)),
  ];
  return (
    <>
      <button
        type="button"
        className="vault-use usage-row"
        aria-expanded={open}
        aria-controls={`usage-log-${entry.id}`}
        onClick={() => setOpen(!open)}
      >
        <span className="vault-glyph" aria-hidden="true">
          <Icon size={14} />
        </span>
        <span className="vault-use-text">
          <b>{entry.title}</b>
          <span className={entry.error ? 'is-error' : undefined}>
            {[formatTime(entry.at, format), label, entry.error ?? changes.join(', ')]
              .filter(Boolean)
              .join(' · ')}
          </span>
        </span>
        {showCosts && entry.costUsd !== null ? (
          <span className="usage-row-cost">
            {money(entry.costUsd)}
            {entry.models?.some((model) => model.billing === 'plan') && <small>API</small>}
          </span>
        ) : entry.pricing ? (
          <span className="usage-row-cost is-label">
            {entry.pricing === 'plan' ? 'ChatGPT plan' : 'No price'}
          </span>
        ) : (
          <span />
        )}
        <ChevronRight size={16} className="usage-chevron" aria-hidden="true" />
      </button>
      {open && <TrustLog entry={entry} showCosts={showCosts} format={format} />}
    </>
  );
}

type Stream<T> = { entries: T[]; next: { at: string; id: string } | null };

function frontier<T extends { at: string }>(stream: Stream<T>) {
  return stream.next ? Date.parse(stream.next.at) : -Infinity;
}

function refreshStream<T extends { id: string }>(current: Stream<T>, fresh: Stream<T>): Stream<T> {
  const boundary = fresh.next && current.entries.findIndex((entry) => entry.id === fresh.next!.id);
  if (boundary === null || boundary === -1) return fresh;
  const ids = new Set(fresh.entries.map((entry) => entry.id));
  return {
    entries: [
      ...fresh.entries,
      ...current.entries.slice(boundary + 1).filter((entry) => !ids.has(entry.id)),
    ],
    next: current.next,
  };
}

function appendStream<T extends { id: string }>(current: Stream<T>, older: Stream<T>): Stream<T> {
  const ids = new Set(current.entries.map((entry) => entry.id));
  return {
    entries: [...current.entries, ...older.entries.filter((entry) => !ids.has(entry.id))],
    next: older.next,
  };
}

function Statement({
  view,
  vault,
  opener,
  session,
  showCosts,
  hidden,
}: {
  view: TrustPage;
  vault: VaultActivity;
  opener(entry: VaultActivityEntry): (() => void) | undefined;
  session?: string;
  showCosts: boolean;
  hidden: boolean;
}) {
  const format = useBrowserDateFormat();
  const [trust, setTrust] = useState<Stream<TrustEntry>>(view);
  const [uses, setUses] = useState<Stream<VaultActivityEntry>>({
    entries: vault.entries,
    next: vault.next ?? null,
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const request = useRef<AbortController | null>(null);
  const sentinel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    request.current?.abort();
    request.current = null;
    setTrust((current) => refreshStream(current, view));
    setUses((current) =>
      refreshStream(current, { entries: vault.entries, next: vault.next ?? null }),
    );
    setLoading(false);
  }, [view, vault]);
  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => {
    if (!hidden) return;
    request.current?.abort();
    request.current = null;
    setLoading(false);
  }, [hidden]);
  const cutoff = Math.max(frontier(trust), frontier(uses));
  const rows: Array<{ at: string; key: string; trust?: TrustEntry; use?: VaultActivityEntry }> = [
    ...trust.entries.map((entry) => ({ at: entry.at, key: `t${entry.id}`, trust: entry })),
    ...uses.entries.map((entry) => ({ at: entry.at, key: `v${entry.id}`, use: entry })),
  ]
    .filter((row) => Date.parse(row.at) >= cutoff)
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  const load = useCallback(async () => {
    if (hidden || request.current || cutoff === -Infinity) return;
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    setError('');
    const query = (next: { at: string; id: string }) =>
      `at=${encodeURIComponent(next.at)}&id=${next.id}${session ? `&session=${session}` : ''}`;
    try {
      const [olderTrust, olderUses] = await Promise.all([
        frontier(trust) === cutoff
          ? api<TrustPage>(`/api/trust/entries?${query(trust.next!)}`, {
              signal: controller.signal,
            })
          : undefined,
        frontier(uses) === cutoff
          ? api<VaultActivity>(`/api/vault/activity?${query(uses.next!)}`, {
              signal: controller.signal,
            })
          : undefined,
      ]);
      if (controller.signal.aborted) return;
      if (olderTrust) setTrust((current) => appendStream(current, olderTrust));
      if (olderUses)
        setUses((current) =>
          appendStream(current, { entries: olderUses.entries, next: olderUses.next ?? null }),
        );
    } catch (cause) {
      if (!controller.signal.aborted) setError(errorMessage(cause));
    } finally {
      if (request.current === controller) {
        request.current = null;
        setLoading(false);
      }
    }
  }, [trust, uses, cutoff, session, hidden]);
  useEffect(() => {
    const target = sentinel.current;
    if (!target || hidden || error || cutoff === -Infinity) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) void load();
      },
      { root: target.closest('.main-workspace'), rootMargin: '0px 0px 240px' },
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [cutoff, error, hidden, load]);
  if (!rows.length && cutoff === -Infinity)
    return <p className="statement-empty">Your activity and the models used will show up here.</p>;
  const days = new Map<string, typeof rows>();
  for (const row of rows) {
    const label = formatDayLabel(row.at, format);
    days.set(label, [...(days.get(label) ?? []), row]);
  }
  return (
    <section className="vault-days" aria-label="Activity">
      {[...days].map(([label, items]) => (
        <div key={label} className="vault-day">
          <h4>{label}</h4>
          <ul>
            {items.map((row) => (
              <li key={row.key}>
                {row.use ? (
                  <VaultUse entry={row.use} open={opener(row.use)} format={format} />
                ) : (
                  <TrustRow entry={row.trust!} showCosts={showCosts} format={format} />
                )}
              </li>
            ))}
          </ul>
        </div>
      ))}
      {error && cutoff > -Infinity ? (
        <Notice>
          {error}{' '}
          <button type="button" onClick={() => void load()}>
            Try again
          </button>
        </Notice>
      ) : cutoff > -Infinity ? (
        <div ref={sentinel} className="usage-load-more" role="status" aria-live="polite">
          {loading && (
            <>
              <LoaderCircle size={16} className="spin" aria-hidden="true" />
              <span>Loading activity…</span>
            </>
          )}
        </div>
      ) : null}
    </section>
  );
}

function SessionStatement({
  session,
  vault,
  opener,
  onClear,
  showCosts,
  hidden,
}: {
  session: string;
  vault: VaultActivity;
  opener(entry: VaultActivityEntry): (() => void) | undefined;
  onClear(): void;
  showCosts: boolean;
  hidden: boolean;
}) {
  const page = usePageData<TrustPage>(`/api/trust/entries?session=${session}`);
  const none = useMemo(() => ({ ...vault, entries: [], next: undefined }), [vault]);
  if (page.error) return <Notice>{page.error}</Notice>;
  if (!page.data) return <Loading label="Opening usage…" />;
  return (
    <>
      <p className="usage-filter">
        One task or run.{' '}
        <button type="button" onClick={onClear}>
          Show all
        </button>
      </p>
      <Statement
        view={page.data}
        vault={none}
        opener={opener}
        session={session}
        showCosts={showCosts}
        hidden={hidden}
      />
    </>
  );
}

function sessionFilter() {
  const match = /^\?session=([0-9a-f-]{36})$/.exec(
    window.location.pathname === '/usage' ? window.location.search : '',
  );
  return match?.[1];
}

const providerNames: Record<string, string> = {
  anthropic: 'Claude',
  openai: 'OpenAI',
  'openai-codex': 'Codex',
  google: 'Gemini',
  groq: 'Groq',
  openrouter: 'OpenRouter',
  other: 'Other',
};

type Metric = 'cost' | 'tokens';

const metricOptions: { value: Metric; label: string }[] = [
  { value: 'cost', label: 'Cost' },
  { value: 'tokens', label: 'Tokens' },
];

const periodOptions = usagePeriods.map((value) => ({ value, label: `${value} days` }));

const measure = (group: UsageAmount, metric: Metric) =>
  metric === 'cost' ? group.costUsd : group.tokens;

const shown = (value: number, metric: Metric) =>
  metric === 'cost'
    ? money(value)
    : formatNumber(value, { notation: 'compact', maximumSignificantDigits: 3 });

function UsageFilter<T extends string | number>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange(value: NoInfer<T>): void;
}) {
  return (
    <ActionMenu
      label={label}
      trigger={
        <button type="button" className="usage-filter-button">
          {options.find((option) => option.value === value)?.label ?? options[0]?.label}
          <LineIcon name="chev" size={14} strokeWidth={2} />
        </button>
      }
    >
      {(close) =>
        options.map((option) => (
          <ActionMenuItem
            key={option.value}
            checked={option.value === value}
            onClick={() => {
              onChange(option.value);
              close();
            }}
          >
            {option.label}
          </ActionMenuItem>
        ))
      }
    </ActionMenu>
  );
}

function Providers({ summary, metric }: { summary: UsagePeriodView; metric: Metric }) {
  const total = summary.providers.reduce((sum, group) => sum + measure(group, metric), 0);
  if (total <= 0) return null;
  return (
    <ul
      className="usage-providers"
      aria-label={metric === 'cost' ? 'Cost by provider' : 'Tokens by provider'}
    >
      {summary.providers.map((group, index) => (
        <li key={group.key} data-rank={Math.min(index, 2)}>
          <span className="usage-provider-name">
            <span aria-hidden="true" />
            {providerNames[group.key] ?? group.key}
          </span>
          <strong>{shown(measure(group, metric), metric)}</strong>
          <small>
            {((measure(group, metric) / total) * 100).toFixed(1)}%{' '}
            {metric === 'cost' ? 'of known cost' : 'of tokens'} ·{' '}
            {metric === 'cost'
              ? `${shown(group.tokens, 'tokens')} tokens`
              : `${group.sessions} ${group.sessions === 1 ? 'session' : 'sessions'}`}
          </small>
        </li>
      ))}
    </ul>
  );
}

function Totals({ summary }: { summary: UsagePeriodView }) {
  const { tokens, messages } = summary;
  const processed = tokens.input + tokens.cacheRead + tokens.cacheWrite + tokens.output;
  const rows: Array<[string, string]> = [
    ['Tokens without cache reads', compact(processed - tokens.cacheRead)],
    ['Processed tokens with cache reads', compact(processed)],
    ['Cached input', compact(tokens.cacheRead)],
    ['Uncached input', compact(tokens.input)],
    ['Cache creation', compact(tokens.cacheWrite)],
    ['Output', compact(tokens.output)],
    ['User messages', formatNumber(messages.user)],
    ['Completed assistant messages', formatNumber(messages.assistant)],
  ];
  return (
    <section className="usage-totals" aria-labelledby="usage-totals-title">
      <div className="usage-totals-head">
        <h2 id="usage-totals-title">Totals</h2>
      </div>
      <dl>
        {rows.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

type BreakdownView = keyof UsagePeriodView['breakdown'];

const breakdownViews: { value: BreakdownView; label: string }[] = [
  { value: 'model', label: 'Model' },
  { value: 'agent', label: 'Agent' },
  { value: 'day', label: 'Day' },
  { value: 'source', label: 'Source' },
];

const sourceLabels: Record<string, string> = {
  user: 'Chat',
  task: 'Task',
  schedule: 'Schedule',
  event: 'Event',
  resume: 'Resumed work',
  [backgroundUsageKey]: 'Background upkeep',
};

function Breakdown({
  summary,
  metric,
  view,
  onViewChange,
  ref,
}: {
  summary: UsagePeriodView;
  metric: Metric;
  view: BreakdownView;
  onViewChange(view: BreakdownView): void;
  ref: React.Ref<HTMLElement>;
}) {
  const id = useId();
  const { agents } = useAgents();
  const format = useDateFormat();
  const groups = summary.breakdown[view];
  const total = groups.reduce((sum, group) => sum + measure(group, metric), 0);
  const rows =
    view === 'day' ? groups : [...groups].sort((a, b) => measure(b, metric) - measure(a, metric));
  function name(key: string) {
    if (view === 'model') return { text: key || 'Unknown model' };
    if (view === 'source')
      return { text: sourceLabels[key] ?? key.charAt(0).toUpperCase() + key.slice(1) };
    if (view === 'day')
      return { text: formatDayLabel(`${key}T12:00:00.000Z`, { ...format, timeZone: 'UTC' }) };
    if (key === backgroundUsageKey) return { text: 'Background upkeep' };
    const agent = agents.find((value) => value.id === key);
    return agent
      ? { text: agent.name, image: botImage(agent.avatar.species, 18) }
      : { text: 'A removed agent' };
  }
  return (
    <section ref={ref} className="usage-breakdown" aria-labelledby={`${id}-title`}>
      <div className="usage-breakdown-head">
        <h2 id={`${id}-title`}>Breakdown</h2>
        <Tabs
          id={id}
          panelId={`${id}-panel`}
          label="Break down by"
          items={breakdownViews}
          value={view}
          onValueChange={onViewChange}
          size="compact"
          className="usage-breakdown-tabs"
        />
      </div>
      {rows.length ? (
        <table id={`${id}-panel`} role="tabpanel">
          <thead>
            <tr>
              <th scope="col">{breakdownViews.find((item) => item.value === view)!.label}</th>
              <th scope="col">Cost</th>
              <th scope="col">Share</th>
              <th scope="col">Tokens</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((group) => {
              const label = name(group.key);
              return (
                <tr key={group.key}>
                  <th scope="row">
                    {label.image && (
                      <img src={label.image} alt="" width={18} height={18} aria-hidden="true" />
                    )}
                    {label.text}
                  </th>
                  <td>{money(group.costUsd)}</td>
                  <td>
                    {total > 0 ? `${((measure(group, metric) / total) * 100).toFixed(1)}%` : '–'}
                  </td>
                  <td>{compact(group.tokens)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      ) : (
        <p id={`${id}-panel`} role="tabpanel" className="usage-breakdown-note">
          No model usage in the last {summary.days} days.
        </p>
      )}
    </section>
  );
}

function PeriodTrend({
  summary,
  metric,
  onShowDays,
}: {
  summary: UsagePeriodView;
  metric: Metric;
  onShowDays(): void;
}) {
  const format = useDateFormat();
  const [selected, setSelected] = useState(Number.POSITIVE_INFINITY);
  const ranks = new Map(summary.providers.map((group, index) => [group.key, Math.min(index, 2)]));
  const at = (key: string) => `${key}T12:00:00.000Z`;
  const columns = summary.daily.map((entry) => ({
    label: new Date(at(entry.day)).toLocaleDateString(format.locale, {
      month: 'short',
      day: 'numeric',
      timeZone: 'UTC',
    }),
    parts: entry.providers.map((part) => ({
      key: part.provider,
      rank: ranks.get(part.provider) ?? 2,
      value: measure(part, metric),
    })),
  }));
  const unit = metric === 'cost' ? 'usd' : 'tokens';
  const series = {
    columns,
    count: columns.length,
    date: (index: number) =>
      date(Date.parse(at(summary.daily[index]!.day)), { ...format, timeZone: 'UTC' }),
  };
  return (
    <section className="usage-trend" aria-labelledby="usage-trend-title">
      <div className="usage-trend-head">
        <h2 id="usage-trend-title">{metric === 'cost' ? 'Daily cost' : 'Daily tokens'}</h2>
        <ChartReadout {...series} selected={selected} unit={unit} />
        <button type="button" className="usage-trend-days" onClick={onShowDays}>
          View daily data
        </button>
      </div>
      <Chart
        {...series}
        selected={selected}
        unit={unit}
        label={metric === 'cost' ? 'Daily cost' : 'Daily tokens'}
        onSelect={setSelected}
      />
    </section>
  );
}

export function Usage({ hidden = false }: { hidden?: boolean }) {
  const [session, setSession] = useState(sessionFilter);
  const [agentId, setAgentId] = useState('');
  const [metric, setMetric] = useState<Metric>('cost');
  const [period, setPeriod] = useState<UsagePeriod>(30);
  const [breakdownView, setBreakdownView] = useState<BreakdownView>('agent');
  const breakdownRef = useRef<HTMLElement>(null);
  const format = useDateFormat();
  const { agents } = useAgents();
  useEffect(() => {
    if (!hidden) setSession(sessionFilter());
  }, [hidden]);
  const trust = usePageData<TrustView>('/api/trust');
  const summary = usePageData<UsagePeriodView>(
    `/api/usage/summary?days=${period}${agentId ? `&agent=${encodeURIComponent(agentId)}` : ''}`,
  );
  const models = usePageData<ModelsResponse>('/api/models');
  const vault = usePageData<VaultActivity>('/api/vault/activity');
  const entries = usePageData<VaultListEntry[]>('/api/vault');
  const sessions = usePageData<VaultSession[]>('/api/vault/sessions');
  const items = vaultItems(entries.data ?? [], sessions.data ?? []);
  const selected = models.data?.connections.find(
    (connection) => connection.id === models.data?.selection?.connectionId,
  );
  const plan = selected?.method === 'subscription' ? modelSource(selected) : undefined;
  function opener(entry: VaultActivityEntry) {
    const item =
      items.find((value) => value.id === entry.itemId) ??
      (!entry.itemId &&
        items.find((value) => value.kind === 'session' && value.origin === entry.origin));
    return item
      ? () => {
          window.history.replaceState({ usage: entry.id }, '');
          navigate(`/vault?item=${encodeURIComponent(item.id)}`);
        }
      : undefined;
  }
  const ready = Boolean(trust.data && vault.data && entries.data);
  useEffect(() => {
    const id = (window.history.state as { usage?: string } | null)?.usage;
    if (hidden || !ready || !id) return;
    window.history.replaceState(null, '');
    [...document.querySelectorAll<HTMLElement>('[data-vault-activity]')]
      .find((row) => row.dataset.vaultActivity === id)
      ?.focus();
  }, [ready, hidden]);
  const error = trust.error || vault.error || models.error;
  const itemsError = entries.error || sessions.error;
  const periodView = summary.data;
  const tokenTotal = periodView
    ? periodView.tokens.input +
      periodView.tokens.cacheRead +
      periodView.tokens.cacheWrite +
      periodView.tokens.output
    : 0;
  const agentOptions = [
    { value: '', label: 'All agents' },
    ...agents.map((agent) => ({ value: agent.id, label: agent.name })),
  ];
  return (
    <div className="content-page secondary-page usage-page" hidden={hidden}>
      <header className="page-heading secondary-heading">
        <PageTitle path="/usage" />
        <div className="secondary-heading-actions">
          <UsageFilter
            label="Usage agents"
            value={agentOptions.some((option) => option.value === agentId) ? agentId : ''}
            options={agentOptions}
            onChange={setAgentId}
          />
          <UsageFilter
            label="Usage metric"
            value={metric}
            options={metricOptions}
            onChange={setMetric}
          />
          <UsageFilter
            label="Usage period"
            value={period}
            options={periodOptions}
            onChange={setPeriod}
          />
          <Button
            variant="ghost"
            size="sm"
            onClick={() =>
              Object.assign(document.createElement('a'), {
                href: `/api/trust/export${session ? `?session=${session}` : ''}`,
                download: '',
              }).click()
            }
          >
            <Download size={16} aria-hidden="true" />
            Export
          </Button>
          <button
            type="button"
            className="usage-refresh"
            aria-label="Refresh usage"
            disabled={trust.refreshing || summary.refreshing}
            onClick={() => {
              void trust.refresh();
              void summary.refresh();
              void vault.refresh();
            }}
          >
            <LineIcon name="refresh" size={16} />
          </button>
          <button
            type="button"
            className="usage-close"
            aria-label="Close"
            onClick={() => navigate('/')}
          >
            <LineIcon name="x" size={16} />
          </button>
        </div>
      </header>
      {itemsError && <Notice>{itemsError}</Notice>}
      {trust.data && vault.data && models.data ? (
        <div className="usage">
          <div className="usage-top">
            <div className="usage-top-summary">
              {periodView && (
                <div className="usage-hero">
                  <p className="usage-hero-total">
                    {metric === 'cost' ? money(periodView.costUsd) : compact(tokenTotal)}
                  </p>
                  <p className="usage-hero-note">
                    {[
                      `Last ${periodView.days} days`,
                      `${formatNumber(periodView.sessions)} ${periodView.sessions === 1 ? 'session' : 'sessions'}`,
                      metric === 'tokens'
                        ? 'processed tokens'
                        : plan
                          ? `Covered by your ${plan}`
                          : 'API estimate · USD',
                    ].join(' · ')}
                  </p>
                </div>
              )}
              <UsageSummary
                view={trust.data}
                plan={plan}
                onSaved={() => {
                  void trust.refresh();
                }}
              />
              {periodView && <Providers summary={periodView} metric={metric} />}
            </div>
            {periodView ? (
              <PeriodTrend
                key={`${periodView.days}-${periodView.agentId ?? ''}`}
                summary={periodView}
                metric={metric}
                onShowDays={() => {
                  setBreakdownView('day');
                  breakdownRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }}
              />
            ) : summary.error ? (
              <Notice>{summary.error}</Notice>
            ) : (
              <Loading label="Adding up usage…" />
            )}
          </div>
          {!session && periodView && <Totals summary={periodView} />}
          {!session && periodView && (
            <Breakdown
              ref={breakdownRef}
              summary={periodView}
              metric={metric}
              view={breakdownView}
              onViewChange={setBreakdownView}
            />
          )}
          {!session && periodView && (
            <footer className="usage-footnote">
              <p>
                {periodView.collectedSince &&
                  `Collection started ${formatDateTime(periodView.collectedSince, format)} · `}
                Updated {formatDateTime(periodView.updatedAt, format)}
              </p>
              <details>
                <summary>About these estimates</summary>
                <p>
                  Each amount is the price a provider reported for a request or, when it reported
                  none, an estimate at that provider’s API prices. Requests covered by a ChatGPT
                  plan count toward tokens but not toward cost.
                  {periodView.unpriced &&
                    ' Some requests in this period have no price, such as a local or free model.'}{' '}
                  Background upkeep is work outside any chat, such as memory and email checks.
                </p>
              </details>
            </footer>
          )}
          {session ? (
            <SessionStatement
              session={session}
              vault={vault.data}
              opener={opener}
              showCosts={!plan}
              hidden={hidden}
              onClear={() => {
                window.history.replaceState(null, '', '/usage');
                setSession(undefined);
              }}
            />
          ) : (
            <Statement
              view={trust.data}
              vault={vault.data}
              opener={opener}
              showCosts={!plan}
              hidden={hidden}
            />
          )}
        </div>
      ) : error ? (
        <Notice>{error}</Notice>
      ) : (
        <Loading label="Opening usage…" />
      )}
    </div>
  );
}
