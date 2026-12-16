import { type CSSProperties, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { LineIcon } from '../components/line-icons';
import { NewRoutine } from '../components/new-routine';
import { TraceDrawer } from '../components/trace-drawer';
import { Button } from '../components/ui';
import { usePageData } from '../hooks/use-page-data';
import { api } from '../lib/api';
import { formatClockTime, useDateFormat } from '../lib/date-format';
import { readSchedule } from '../../shared/schedule-timing';
import { botImage, openChatMessage, useAgents } from '../lib/agents';
import type { Schedule, ScheduleHistory, ScheduleRun } from '../../shared/contracts';

const HOUR = 58;
const DAY = 86_400_000;
const TONES = 5;

type Chip = {
  key: string;
  title: string;
  day: number;
  minutes: number;
  tone: number;
  state: 'done' | 'failed' | 'running' | 'upcoming';
  sub?: string;
  scheduleId: string;
  messageId?: string | null;
  chatAgentId?: string | null;
  turnId?: string;
};

function startOfWeek(at: number) {
  const day = new Date(at);
  day.setHours(0, 0, 0, 0);
  day.setDate(day.getDate() - day.getDay());
  return day.getTime();
}

function addDays(at: number, days: number) {
  const day = new Date(at);
  day.setDate(day.getDate() + days);
  return day.getTime();
}

function clock(date: Date) {
  return formatClockTime(
    `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`,
  );
}

function dayName(at: number, now: number) {
  const days = Math.round((startOfDay(at) - startOfDay(now)) / DAY);
  if (days === 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  if (days === -1) return 'Yesterday';
  return new Date(at).toLocaleDateString(undefined, { weekday: 'short' });
}

function startOfDay(at: number) {
  const day = new Date(at);
  day.setHours(0, 0, 0, 0);
  return day.getTime();
}

function upcomingTimes(schedule: Schedule, from: number, to: number, now: number) {
  if (!schedule.enabled) return [];
  if (schedule.kind === 'once' || !schedule.cron) {
    const at = schedule.runAt ? Date.parse(schedule.runAt) : NaN;
    return at > now && at >= from && at < to ? [at] : [];
  }
  const { frequency, time, day } = readSchedule(schedule.cron);
  if (frequency === 'custom') {
    const at = schedule.nextRun ? Date.parse(schedule.nextRun) : NaN;
    return at >= from && at < to ? [at] : [];
  }
  const [hour, minute] = time.split(':').map(Number);
  const zone = validZone(schedule.timeZone);
  const start = wallDate(from - 86_400_000, zone);
  const times: number[] = [];
  for (let index = 0; index < 9; index++) {
    const date = new Date(Date.UTC(start.year, start.month, start.day + index));
    const weekday = date.getUTCDay();
    const runs =
      frequency === 'daily' ||
      (frequency === 'weekdays' && weekday >= 1 && weekday <= 5) ||
      (frequency === 'weekends' && (weekday === 0 || weekday === 6)) ||
      (frequency === 'weekly' && weekday === Number(day)) ||
      (frequency === 'monthly' && date.getUTCDate() === Number(day));
    if (!runs) continue;
    const at = zonedInstant(
      date.getUTCFullYear(),
      date.getUTCMonth(),
      date.getUTCDate(),
      hour!,
      minute!,
      zone,
    );
    if (at > now && at >= from && at < to) times.push(at);
  }
  return times;
}

function validZone(timeZone: string) {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone });
    return timeZone;
  } catch {
    return undefined;
  }
}

function wallParts(at: number, timeZone?: string) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    })
      .formatToParts(at)
      .map((part) => [part.type, Number(part.value)]),
  ) as Record<string, number>;
  return parts;
}

function wallDate(at: number, timeZone?: string) {
  const parts = wallParts(at, timeZone);
  return { year: parts.year!, month: parts.month! - 1, day: parts.day! };
}

function zoneOffset(at: number, timeZone?: string) {
  const parts = wallParts(at, timeZone);
  return (
    Date.UTC(parts.year!, parts.month! - 1, parts.day!, parts.hour!, parts.minute!, parts.second!) -
    Math.floor(at / 1000) * 1000
  );
}

function zonedInstant(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  timeZone?: string,
) {
  const wall = Date.UTC(year, month, day, hour, minute);
  const guess = wall - zoneOffset(wall, timeZone);
  return wall - zoneOffset(guess, timeZone);
}

function useRuns(week: number) {
  const first = usePageData<ScheduleHistory>('/api/schedule-runs?limit=100');
  const [older, setOlder] = useState<{ runs: ScheduleRun[]; cursor: string | null } | null>(null);
  const runs = useMemo(
    () => [...(first.data?.runs ?? []), ...(older?.runs ?? [])],
    [first.data, older],
  );
  const cursor = older ? older.cursor : (first.data?.nextCursor ?? null);
  const oldest = runs.at(-1);
  const needMore = Boolean(cursor && oldest && Date.parse(oldest.scheduledFor) > week);
  useEffect(() => {
    if (!needMore || !cursor) return;
    let current = true;
    void api<ScheduleHistory>(`/api/schedule-runs?limit=100&cursor=${encodeURIComponent(cursor)}`)
      .then((page) => {
        if (current)
          setOlder((previous) => ({
            runs: [...(previous?.runs ?? []), ...page.runs],
            cursor: page.nextCursor,
          }));
      })
      .catch(() => {
        if (current) setOlder((previous) => ({ runs: previous?.runs ?? [], cursor: null }));
      });
    return () => {
      current = false;
    };
  }, [needMore, cursor]);
  return { runs, loading: first.loading && !first.data };
}

function zoneName(timeZone: string, timeZoneName: 'short' | 'longGeneric') {
  return (
    new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName })
      .formatToParts(new Date())
      .find((part) => part.type === 'timeZoneName')?.value ?? ''
  );
}

function timeZoneLabel(timeZone: string) {
  const generic = zoneName(timeZone, 'longGeneric');
  const region = / Standard Time$/.test(generic) ? generic.replace(/ Standard Time$/, '') : '';
  const place =
    region && !region.includes(' ')
      ? region
      : (timeZone.split('/').pop()?.replaceAll('_', ' ') ?? timeZone);
  const offset = zoneName(timeZone, 'short');
  const short =
    /^GMT[+-]/.test(offset) && / Time$/.test(generic)
      ? generic
          .split(' ')
          .map((word) => word[0])
          .join('')
      : offset;
  return short ? `Times in ${place} (${short})` : `Times in ${place}`;
}

export function ScheduleCalendar({
  onNavigate,
  traces = false,
}: {
  onNavigate(path: string): void;
  traces?: boolean;
}) {
  const dateFormat = useDateFormat();
  const { agents } = useAgents();
  const main = agents.find((agent) => agent.isDefault);
  const agentFor = (scheduleId: string) =>
    agents.find(
      (agent) => agent.id === schedules.find((schedule) => schedule.id === scheduleId)?.agentId,
    ) ?? main;
  const openRun = (messageId: string, chatAgentId?: string | null) =>
    openChatMessage(
      messageId,
      agents.find((agent) => agent.id === chatAgentId),
    );
  const nameFor = (scheduleId: string) => agentFor(scheduleId)?.name ?? 'Mates';
  const openSchedule = (scheduleId: string) =>
    onNavigate(`/tasks?schedule=${encodeURIComponent(scheduleId)}`);
  const face = (size: number, scheduleId: string) =>
    botImage(agentFor(scheduleId)?.avatar.species, size);
  const [trace, setTrace] = useState<string>();
  const body = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState<{
    day: number;
    minutes: number;
    left: number;
    top: number;
  } | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [week, setWeek] = useState(() => startOfWeek(Date.now()));
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  const schedules = usePageData<Schedule[]>('/api/schedules').data ?? [];
  const { runs } = useRuns(week);
  const end = addDays(week, 7);
  const tones = new Map(schedules.map((schedule, index) => [schedule.id, index % TONES]));
  const chips = (() => {
    const list: Chip[] = [];
    for (const run of runs) {
      const at = Date.parse(run.scheduledFor);
      if (at < week || at >= end) continue;
      const date = new Date(at);
      list.push({
        key: run.id,
        scheduleId: run.scheduleId,
        title: run.title,
        day: Math.round((startOfDay(at) - week) / DAY),
        minutes: date.getHours() * 60 + date.getMinutes(),
        tone: tones.get(run.scheduleId) ?? 0,
        state:
          run.status === 'failed'
            ? 'failed'
            : run.status === 'running' || run.status === 'waiting'
              ? 'running'
              : 'done',
        sub: run.messagePreview?.trim() || undefined,
        messageId: run.messageId,
        chatAgentId: run.chatAgentId,
        turnId: run.turnId,
      });
    }
    for (const schedule of schedules)
      for (const at of upcomingTimes(schedule, week, end, now)) {
        const date = new Date(at);
        list.push({
          key: `${schedule.id}-${at}`,
          scheduleId: schedule.id,
          title: schedule.title,
          day: Math.round((startOfDay(at) - week) / DAY),
          minutes: date.getHours() * 60 + date.getMinutes(),
          tone: tones.get(schedule.id) ?? 0,
          state: 'upcoming',
          sub: clock(date),
        });
      }
    list.sort((a, b) => a.day - b.day || a.minutes - b.minutes);
    return list.map((chip, index) => {
      const next = list[index + 1];
      return next && next.day === chip.day && next.minutes - chip.minutes < 54
        ? { ...chip, sub: undefined }
        : chip;
    });
  })();
  const scroller = useRef<HTMLDivElement>(null);
  const earliest = Math.min(7, ...chips.map((chip) => Math.floor(chip.minutes / 60)));
  useLayoutEffect(() => {
    if (scroller.current) scroller.current.scrollTop = earliest * HOUR;
  }, [week]);
  const days = Array.from({ length: 7 }, (_, index) => addDays(week, index));
  const today = days.findIndex((day) => day === startOfDay(now));
  const nowDate = new Date(now);
  const nowMinutes = nowDate.getHours() * 60 + nowDate.getMinutes();
  const range = new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).formatRange(new Date(week), new Date(addDays(week, 6)));
  const weekAgents = [
    ...chips
      .reduce((counts, chip) => {
        const agent = agentFor(chip.scheduleId);
        const key = agent?.id ?? '';
        const entry = counts.get(key) ?? { scheduleId: chip.scheduleId, runs: 0 };
        entry.runs++;
        return counts.set(key, entry);
      }, new Map<string, { scheduleId: string; runs: number }>())
      .values(),
  ];
  const upcoming = schedules
    .filter((schedule) => schedule.enabled && schedule.nextRun)
    .sort((a, b) => a.nextRun!.localeCompare(b.nextRun!))
    .slice(0, 3);
  const recent = runs.slice(0, 3);
  return (
    <div className="schedule-calendar">
      <header className="schedule-calendar-head">
        <h1>Schedule</h1>
        <span className="schedule-calendar-zone">{timeZoneLabel(dateFormat.timeZone)}</span>
        <span className="schedule-calendar-spacer" />
        <div className="schedule-calendar-nav">
          <button
            type="button"
            className="schedule-calendar-step"
            aria-label="Previous week"
            onClick={() => setWeek(addDays(week, -7))}
          >
            <LineIcon name="left" size={18} />
          </button>
          <Button
            variant="outline"
            size="sm"
            className="schedule-calendar-today"
            onClick={() => setWeek(startOfWeek(Date.now()))}
          >
            Today
          </Button>
          <button
            type="button"
            className="schedule-calendar-step"
            aria-label="Next week"
            onClick={() => setWeek(addDays(week, 7))}
          >
            <LineIcon name="right" size={18} />
          </button>
        </div>
        <span className="schedule-calendar-range">{range}</span>
        <Button
          className="schedule-calendar-new"
          aria-haspopup="dialog"
          onClick={() => {
            const width = body.current?.clientWidth ?? 0;
            const day = today >= 0 ? days[today]! : week;
            setDraft({
              day,
              minutes: Math.min(23, new Date(now).getHours() + 1) * 60,
              left: Math.max(8, width - 312 - 360 - 16),
              top: 8,
            });
          }}
        >
          <LineIcon name="plus" size={16} strokeWidth={2.2} />
          <span className="schedule-calendar-new-label">New routine</span>
        </Button>
      </header>
      <div className="schedule-calendar-body" ref={body}>
        <section className="schedule-calendar-week" aria-label="Runs this week">
          <div className="schedule-calendar-days">
            <span />
            {days.map((day, index) => {
              const date = new Date(day);
              return (
                <span key={day} className={index === today ? 'is-today' : undefined}>
                  <span>{date.toLocaleDateString(undefined, { weekday: 'short' })}</span>
                  <b>{date.getDate()}</b>
                </span>
              );
            })}
          </div>
          <div className="schedule-calendar-scroll" ref={scroller}>
            <div
              className="schedule-calendar-grid"
              style={{ '--hour': `${HOUR}px` } as CSSProperties}
            >
              <div className="schedule-calendar-hours" aria-hidden="true">
                {Array.from({ length: 24 }, (_, hour) => (
                  <span key={hour}>
                    {formatClockTime(`${String(hour).padStart(2, '0')}:00`).replace(':00', '')}
                  </span>
                ))}
              </div>
              {days.map((day, index) => (
                <div
                  key={day}
                  className={`schedule-calendar-day${index === today ? ' is-today' : ''}`}
                  onClick={(event) => {
                    if (event.target !== event.currentTarget || !body.current) return;
                    const column = event.currentTarget.getBoundingClientRect();
                    const frame = body.current.getBoundingClientRect();
                    const offset = event.clientY - column.top;
                    setDraft({
                      day,
                      minutes: Math.min(23 * 60 + 30, Math.floor(offset / (HOUR / 2)) * 30),
                      left: Math.min(
                        Math.max(8, column.left - frame.left + 77),
                        Math.max(8, frame.width - 368),
                      ),
                      top: Math.min(
                        Math.max(8, event.clientY - frame.top - 120),
                        Math.max(8, frame.height - 460),
                      ),
                    });
                  }}
                >
                  {index === today && (
                    <span
                      className="schedule-calendar-now"
                      style={{ top: (nowMinutes / 60) * HOUR }}
                      aria-hidden="true"
                    />
                  )}
                  {chips
                    .filter((chip) => chip.day === index)
                    .map((chip) => {
                      const content = (
                        <>
                          <span className="schedule-chip-top">
                            <img src={face(16, chip.scheduleId)} alt="" width={14} height={14} />
                            <span className="schedule-chip-title">{chip.title}</span>
                            {chip.state === 'done' && (
                              <LineIcon name="check" size={13} strokeWidth={3} aria-label="Ran" />
                            )}
                            {chip.state === 'failed' && (
                              <LineIcon name="x" size={13} strokeWidth={3} aria-label="Failed" />
                            )}
                          </span>
                          {chip.sub && (
                            <span className="schedule-chip-sub">
                              {chip.state === 'upcoming'
                                ? `${chip.sub} · ${nameFor(chip.scheduleId)}`
                                : chip.sub}
                            </span>
                          )}
                        </>
                      );
                      const style = {
                        top: (chip.minutes / 60) * HOUR + 2,
                      } as CSSProperties;
                      const traced = traces && chip.turnId;
                      return chip.state === 'upcoming' ? (
                        <button
                          key={chip.key}
                          type="button"
                          className="schedule-chip"
                          data-state={chip.state}
                          data-tone={chip.tone}
                          data-tall={chip.sub ? true : undefined}
                          style={style}
                          aria-label={`Open ${chip.title} on Scheduled`}
                          onClick={() => openSchedule(chip.scheduleId)}
                        >
                          {content}
                        </button>
                      ) : chip.messageId || traced ? (
                        <button
                          key={chip.key}
                          type="button"
                          className="schedule-chip"
                          data-state={chip.state}
                          data-tone={chip.tone}
                          data-tall={chip.sub ? true : undefined}
                          data-selected={traced && trace === chip.turnId ? true : undefined}
                          style={style}
                          onClick={() =>
                            traced
                              ? setTrace(chip.turnId)
                              : openRun(chip.messageId!, chip.chatAgentId)
                          }
                        >
                          {content}
                        </button>
                      ) : (
                        <span
                          key={chip.key}
                          className="schedule-chip"
                          data-state={chip.state}
                          data-tone={chip.tone}
                          data-tall={chip.sub ? true : undefined}
                          style={style}
                        >
                          {content}
                        </span>
                      );
                    })}
                </div>
              ))}
            </div>
          </div>
        </section>
        {draft && (
          <NewRoutine
            key={`${draft.day}-${draft.minutes}`}
            day={new Date(draft.day)}
            minutes={draft.minutes}
            style={{ left: draft.left, top: draft.top }}
            onClose={() => setDraft(null)}
          />
        )}
        <aside className="schedule-calendar-side" aria-label="Schedule summary">
          <section>
            <h2>Agents this week</h2>
            <ul className="schedule-calendar-agents">
              {weekAgents.length ? (
                weekAgents.map((entry) => (
                  <li key={entry.scheduleId}>
                    <img src={face(62, entry.scheduleId)} alt="" width={22} height={22} />
                    <span>{nameFor(entry.scheduleId)}</span>
                    <span>{entry.runs} runs</span>
                  </li>
                ))
              ) : (
                <li>
                  <img src={botImage(main?.avatar.species, 62)} alt="" width={22} height={22} />
                  <span>{main?.name ?? 'Mates'}</span>
                  <span>0 runs</span>
                </li>
              )}
            </ul>
          </section>
          {upcoming.length > 0 && (
            <section>
              <h2>Upcoming runs</h2>
              {upcoming.map((schedule) => {
                const at = Date.parse(schedule.nextRun!);
                return (
                  <button
                    key={schedule.id}
                    type="button"
                    className="schedule-calendar-upcoming"
                    onClick={() => openSchedule(schedule.id)}
                  >
                    <img src={face(62, schedule.id)} alt="" width={32} height={32} />
                    <span>
                      <strong>{schedule.title}</strong>
                      <span>
                        {nameFor(schedule.id)} · {dayName(at, now)} at {clock(new Date(at))}
                      </span>
                    </span>
                  </button>
                );
              })}
            </section>
          )}
          {recent.length > 0 && (
            <section>
              <div className="schedule-calendar-side-head">
                <h2>Recent runs</h2>
                <a
                  href="/tasks"
                  onClick={(event) => {
                    event.preventDefault();
                    onNavigate('/tasks');
                  }}
                >
                  All runs
                </a>
              </div>
              <div className="schedule-calendar-recent">
                {recent.map((run) => {
                  const at = Date.parse(run.scheduledFor);
                  const failed = run.status === 'failed';
                  return (
                    <button
                      key={run.id}
                      type="button"
                      data-failed={failed || undefined}
                      disabled={!run.messageId}
                      onClick={() => run.messageId && openRun(run.messageId, run.chatAgentId)}
                    >
                      <LineIcon
                        name={failed ? 'x' : 'check'}
                        size={15}
                        strokeWidth={3}
                        className="schedule-calendar-recent-state"
                      />
                      <img src={face(62, run.scheduleId)} alt="" width={24} height={24} />
                      <span>
                        <strong>{run.title}</strong>
                        <span>
                          {nameFor(run.scheduleId)} · {dayName(at, now)}
                          {failed ? ' · Failed' : ` ${clock(new Date(at))}`}
                        </span>
                      </span>
                      <LineIcon name="right" size={15} />
                    </button>
                  );
                })}
              </div>
              <p className="schedule-calendar-hint">
                {traces
                  ? 'Select any past run on the calendar to open its trace.'
                  : 'Select any past run on the calendar to open its result in chat.'}
              </p>
            </section>
          )}
        </aside>
      </div>
      {trace && (
        <TraceDrawer key={trace} changed={trace} turn={trace} onClose={() => setTrace(undefined)} />
      )}
    </div>
  );
}
