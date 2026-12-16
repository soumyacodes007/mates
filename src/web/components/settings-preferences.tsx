import { useEffect, useId, useRef, useState } from 'react';
import type { AccountPreferences, AccountTheme } from '../../shared/account';
import type { ModelsResponse } from '../../shared/models';
import type { HourCycle } from '../../shared/contracts';
import type { AccountControls } from './account-menu';
import type { useDesktopSettings } from './desktop-settings';
import { LineIcon } from './line-icons';
import { SettingRow } from './setting-row';
import { Button, Loading, Notice, Switch } from './ui';
import { SearchPicker } from './search-picker';
import { TimeZonePicker } from './time-zone-picker';
import { TimePicker } from './time-picker';
import { useSettingsDraft } from './settings-drafts';
import { usePageData } from '../hooks/use-page-data';
import { errorMessage } from '../lib/api';
import { desktopZoomAvailable, getDesktopZoomFactor, setDesktopZoomFactor } from '../lib/desktop';
import { savePreferences } from '../lib/preferences';
import {
  backgrounds,
  chatColors,
  codeFonts,
  fonts,
  saveAppearance,
  useAppearance,
} from '../lib/appearance';
import { currentTheme } from '../lib/theme';
import { localeRegion } from '../../shared/date-locale';
import { communityLinks, legalLinks } from '../../shared/onboarding';
import {
  dateFormatFrom,
  formatCalendarDate,
  formatClockTime,
  dayKey,
  formatTime,
  regionLocale,
  regions,
  useBrowserRegion,
  usesTwelveHourClock,
} from '../lib/date-format';

const quietKeys = ['quietHoursEnabled', 'quietStart', 'quietEnd', 'proactivePaused'] as const;
const clocks: Array<{ value: HourCycle; label: string }> = [
  { value: 'auto', label: 'Automatic' },
  { value: 'h12', label: '12-hour' },
  { value: 'h23', label: '24-hour' },
];
const regionLabels = {
  choose: 'Choose region',
  search: 'Search regions',
  placeholder: 'Search country or region',
  clear: 'Clear region search',
  list: 'Regions',
  empty: 'No regions found.',
};
const fontSizeSteps = [0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2];

function ThemePreview({ theme }: { theme: AccountTheme }) {
  return (
    <span className={`account-theme-sample ${theme}`} aria-hidden="true">
      {(theme === 'system' ? ['light', 'dark'] : [theme]).map((appearance) => (
        <span className={`account-theme-scene ${appearance}`} key={appearance} />
      ))}
    </span>
  );
}

function FontSizeControls() {
  const id = useId();
  const [factor, setFactor] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pending = useRef(false);
  const revision = useRef(0);
  useEffect(() => {
    let active = true;
    const refresh = () => {
      if (pending.current) return;
      const current = ++revision.current;
      void getDesktopZoomFactor().then(
        (value) => {
          if (active && revision.current === current) {
            setFactor(value);
            setError('');
          }
        },
        (cause) => {
          if (active && revision.current === current) {
            setFactor(null);
            setError(errorMessage(cause));
          }
        },
      );
    };
    refresh();
    window.addEventListener('resize', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      active = false;
      window.removeEventListener('resize', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, []);
  async function change(value: number) {
    if (pending.current) return;
    pending.current = true;
    const current = ++revision.current;
    setBusy(true);
    setError('');
    try {
      const saved = await setDesktopZoomFactor(value);
      if (revision.current === current) setFactor(saved);
    } catch (cause) {
      if (revision.current === current) {
        setError(errorMessage(cause));
        try {
          const actual = await getDesktopZoomFactor();
          if (revision.current === current) setFactor(actual);
        } catch {
          if (revision.current === current) setFactor(null);
        }
      }
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  return (
    <SettingRow
      title="Interface size"
      hint="The size of text and controls in Mates."
      extra={error && <Notice>{error}</Notice>}
    >
      <MenuSelect
        label="Interface size"
        value={factor === null ? '' : String(Math.round(factor * 100))}
        disabled={busy || factor === null}
        options={sizeOptions}
        onChange={(value) => void change(Number(value) / 100)}
      />
    </SettingRow>
  );
}

const sizeOptions = fontSizeSteps.map((step) => {
  const percent = String(Math.round(step * 100));
  return [percent, `${percent}%`] as const;
});

function MenuSelect({
  label,
  value,
  options,
  disabled,
  onChange,
}: {
  label: string;
  value: string;
  options: readonly (readonly [string, string])[];
  disabled?: boolean;
  onChange(value: string): void;
}) {
  return (
    <span className="settings-select menu-select" data-disabled={disabled || undefined}>
      {options.find(([key]) => key === value)?.[1] ?? '—'}
      <LineIcon name="chev" size={14} strokeWidth={2} />
      <select
        aria-label={label}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
      >
        {options.map(([key, text]) => (
          <option key={key} value={key}>
            {text}
          </option>
        ))}
      </select>
    </span>
  );
}

function AppearanceRows({
  theme,
  themeBusy,
  onTheme,
  desktop,
}: {
  theme: AccountTheme | undefined;
  themeBusy: boolean;
  onTheme(theme: AccountTheme): void;
  desktop: boolean;
}) {
  const look = useAppearance();
  const mode = currentTheme();
  const color = chatColors.find((entry) => entry.id === look.chatColor) ?? chatColors[0];
  return (
    <section className="account-region">
      <SettingRow
        title="Theme"
        hint="Light or dark colors. System follows the setting of your device."
      >
        <MenuSelect
          label="Theme"
          value={theme ?? 'system'}
          disabled={themeBusy}
          options={[
            ['system', 'System'],
            ['light', 'Light'],
            ['dark', 'Dark'],
          ]}
          onChange={(value) => onTheme(value as AccountTheme)}
        />
      </SettingRow>
      <SettingRow title="Chat color" hint="Tints the bubbles of your messages.">
        <span className="appearance-color">
          <span
            className="appearance-swatch"
            style={{ background: color[mode] || 'var(--chat-sent)' }}
          />
          <select
            aria-label="Chat color"
            value={color.id}
            onChange={(event) => saveAppearance({ chatColor: event.target.value })}
          >
            {chatColors.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.label}
              </option>
            ))}
          </select>
        </span>
      </SettingRow>
      <SettingRow
        title="Your bubbles"
        hint="In a chat with an agent, your bubbles take the agent's color. Only you see it."
      >
        <Switch
          checked={look.agentBubbles}
          aria-label="Your bubbles"
          onCheckedChange={(agentBubbles) => saveAppearance({ agentBubbles })}
        />
      </SettingRow>
      <SettingRow title="Chat background" hint="Each theme keeps its own color.">
        <MenuSelect
          label="Chat background"
          value={look.background[mode]}
          options={backgrounds.map((entry) => [entry.id, entry.label] as const)}
          onChange={(value) =>
            saveAppearance({ background: { ...look.background, [mode]: value } })
          }
        />
      </SettingRow>
      <SettingRow title="Language" hint="Mates shows menus, buttons and messages in this language.">
        <MenuSelect label="Language" value="en" options={[['en', 'English']]} onChange={() => {}} />
      </SettingRow>
      {desktop && desktopZoomAvailable() ? (
        <FontSizeControls />
      ) : (
        <SettingRow title="Interface size" hint="The size of text and controls in Mates.">
          <MenuSelect
            label="Interface size"
            value={String(look.size)}
            options={sizeOptions}
            onChange={(value) => saveAppearance({ size: Number(value) })}
          />
        </SettingRow>
      )}
      <SettingRow title="Interface font" hint="The font of menus, chats and settings.">
        <MenuSelect
          label="Interface font"
          value={look.font}
          options={fonts.map((entry) => [entry.id, entry.label] as const)}
          onChange={(font) => saveAppearance({ font })}
        />
      </SettingRow>
      <SettingRow title="Code font" hint="The font of code, terminals and file paths.">
        <MenuSelect
          label="Code font"
          value={look.codeFont}
          options={codeFonts.map((entry) => [entry.id, entry.label] as const)}
          onChange={(codeFont) => saveAppearance({ codeFont })}
        />
      </SettingRow>
    </section>
  );
}

export function AppearancePreferences({
  account,
  native,
  desktop,
}: {
  account: AccountControls;
  native: ReturnType<typeof useDesktopSettings>;
  desktop: boolean;
}) {
  const [error, setError] = useState('');
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  const theme = desktop ? native.settings?.theme : account.theme;
  const themeBusy = desktop ? native.busy || !native.settings : account.saving;
  return (
    <>
      <div className="account-theme-previews" role="group" aria-label="Theme">
        {(['system', 'light', 'dark'] as AccountTheme[]).map((value) => {
          const label = value[0].toUpperCase() + value.slice(1);
          return (
            <button
              key={value}
              type="button"
              aria-label={`${label} theme`}
              aria-pressed={theme === value}
              disabled={themeBusy}
              onClick={() => {
                setError('');
                void (desktop ? native.save({ theme: value }) : account.onTheme(value)).catch(
                  (cause) => {
                    if (active.current) setError(errorMessage(cause));
                  },
                );
              }}
            >
              <ThemePreview theme={value} />
              <span className="account-theme-label">{label}</span>
            </button>
          );
        })}
      </div>
      <AppearanceRows
        theme={theme}
        themeBusy={themeBusy}
        desktop={desktop}
        onTheme={(value) => {
          setError('');
          void (desktop ? native.save({ theme: value }) : account.onTheme(value)).catch((cause) => {
            if (active.current) setError(errorMessage(cause));
          });
        }}
      />
      {error && <Notice>{error}</Notice>}
    </>
  );
}

export function GeneralPreferences({ onReplayOnboarding }: { onReplayOnboarding?(): void }) {
  const {
    data,
    loading,
    error: loadError,
    refresh,
  } = usePageData<AccountPreferences>('/api/preferences');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const controller = useRef<AbortController | null>(null);
  const active = useRef(true);
  const id = useId();
  const detected = useBrowserRegion();
  const [example] = useState(() => new Date());
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      controller.current?.abort();
    };
  }, []);
  useSettingsDraft('general', { changes: [], busy, save: async () => !busy, discard: () => {} });
  async function save(change: Partial<AccountPreferences>) {
    if (controller.current) return;
    const request = new AbortController();
    controller.current = request;
    setBusy(true);
    setError('');
    try {
      await savePreferences(change, request.signal);
    } catch (cause) {
      if (!request.signal.aborted) setError(errorMessage(cause));
    } finally {
      if (controller.current === request) {
        controller.current = null;
        if (!request.signal.aborted) setBusy(false);
      }
    }
  }
  const region = data ? (localeRegion(data.locale) ?? 'auto') : 'auto';
  const names = new Intl.DisplayNames(['en'], { type: 'region' });
  const regionOptions = [
    {
      value: 'auto',
      label: `Automatic (${names.of(detected) ?? detected})`,
      keywords: `location ${detected}`,
    },
    ...[...new Set([region, detected, ...regions])]
      .filter((value) => value !== 'auto')
      .map((value) => ({ value, label: names.of(value) ?? value, keywords: value }))
      .sort((a, b) => a.label.localeCompare(b.label, 'en')),
  ];
  const format = data ? dateFormatFrom(data) : null;
  const zones = format
    ? [...new Set([format.timeZone, ...(Intl.supportedValuesOf?.('timeZone') ?? [])])].sort()
    : [];
  return (
    <>
      <div className="settings-group">
        <header className="settings-group-head">
          <h3 className="settings-group-title" id={`${id}-date`}>
            Date & time
          </h3>
          {format && (
            <time
              className="settings-date-example"
              dateTime={example.toISOString()}
              aria-label="Date and time example"
            >
              <span>{formatCalendarDate(dayKey(example, format), format)}</span>
              <span>{formatTime(example, format)}</span>
            </time>
          )}
        </header>
        <section className="account-region" aria-labelledby={`${id}-date`}>
          {data && format ? (
            <>
              <SettingRow
                title="Region"
                titleId={`${id}-region`}
                hint="Date and number formatting."
              >
                <SearchPicker
                  value={region}
                  options={regionOptions}
                  labels={regionLabels}
                  labelledBy={`${id}-region`}
                  disabled={busy}
                  onChange={(value) => {
                    if (value !== region)
                      void save({ locale: value === 'auto' ? null : regionLocale(value) });
                  }}
                />
              </SettingRow>
              <SettingRow title="Clock" titleId={`${id}-clock`} hint="How times are written.">
                <div className="settings-segmented" role="group" aria-labelledby={`${id}-clock`}>
                  {clocks.map((option) => (
                    <Button
                      key={option.value}
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={busy}
                      aria-pressed={data.hourCycle === option.value}
                      onClick={() => {
                        if (data.hourCycle !== option.value) void save({ hourCycle: option.value });
                      }}
                    >
                      {option.label}
                    </Button>
                  ))}
                </div>
              </SettingRow>
              <SettingRow
                title="Time zone"
                titleId={`${id}-zone`}
                hint="Used for schedules and quiet hours."
              >
                <TimeZonePicker
                  value={format.timeZone}
                  zones={zones}
                  labelledBy={`${id}-zone`}
                  disabled={busy}
                  onChange={(timeZone) => {
                    if (timeZone !== data.timeZone) void save({ timeZone });
                  }}
                />
              </SettingRow>
            </>
          ) : loading ? (
            <Loading />
          ) : (
            <Notice>
              {loadError || 'Date and time settings could not be loaded.'}
              <Button variant="ghost" size="sm" onClick={() => void refresh()}>
                Try again
              </Button>
            </Notice>
          )}
        </section>
      </div>
      {onReplayOnboarding && (
        <div className="settings-group">
          <h3 className="settings-group-title">App</h3>
          <section className="account-region">
            <SettingRow title="Onboarding" hint="Answer the setup questions again.">
              <Button variant="outline" size="sm" onClick={onReplayOnboarding}>
                Replay
              </Button>
            </SettingRow>
          </section>
        </div>
      )}
      <div className="settings-group">
        <h3 className="settings-group-title">About</h3>
        <section className="account-region account-links">
          <SettingRow
            title="Community"
            hint={
              <>
                Ask questions and share ideas in{' '}
                <a href={communityLinks.discussions} target="_blank" rel="noreferrer">
                  GitHub Discussions
                </a>
                .
              </>
            }
          />
          <SettingRow
            title="Legal"
            hint={
              <>
                <a href={legalLinks.license} target="_blank" rel="noreferrer">
                  License
                </a>
                {' · '}
                <a href={legalLinks.privacy} target="_blank" rel="noreferrer">
                  Privacy policy
                </a>
              </>
            }
          />
        </section>
      </div>
      {error && <Notice>{error}</Notice>}
    </>
  );
}

export function QuietHours() {
  const {
    data,
    loading,
    error: loadError,
    refresh,
  } = usePageData<AccountPreferences>('/api/preferences');
  const unpriced = usePageData<ModelsResponse>('/api/models').data?.unpricedPreparationModel;
  const [draft, setDraft] = useState<AccountPreferences | null>(null);
  const previous = useRef<AccountPreferences | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const request = useRef<AbortController | null>(null);
  const id = useId();
  useEffect(() => {
    if (!data) return;
    const baseline = previous.current;
    setDraft((current) =>
      !current || !baseline
        ? data
        : {
            ...data,
            ...Object.fromEntries(
              quietKeys
                .filter((key) => current[key] !== baseline[key])
                .map((key) => [key, current[key]]),
            ),
          },
    );
    previous.current = data;
  }, [data]);
  useEffect(() => () => request.current?.abort(), []);
  const format = data ? dateFormatFrom(data) : null;
  const changes =
    !data || !draft || !format
      ? []
      : [
          {
            label: 'Automatic preparation',
            before: data.proactivePaused ? 'Off' : 'On',
            after: draft.proactivePaused ? 'Off' : 'On',
          },
          {
            label: 'Quiet hours',
            before: data.quietHoursEnabled ? 'On' : 'Off',
            after: draft.quietHoursEnabled ? 'On' : 'Off',
          },
          {
            label: 'From',
            before: formatClockTime(data.quietStart, format),
            after: formatClockTime(draft.quietStart, format),
          },
          {
            label: 'Until',
            before: formatClockTime(data.quietEnd, format),
            after: formatClockTime(draft.quietEnd, format),
          },
        ].filter((change) => change.before !== change.after);
  async function save() {
    if (!data || !draft || request.current) return false;
    const current = draft;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError('');
    try {
      const saved = await savePreferences(
        Object.fromEntries(
          quietKeys.filter((key) => current[key] !== data[key]).map((key) => [key, current[key]]),
        ),
        controller.signal,
      );
      if (controller.signal.aborted) return false;
      setDraft((latest) =>
        !latest
          ? saved
          : {
              ...saved,
              ...Object.fromEntries(
                quietKeys
                  .filter((key) => latest[key] !== current[key])
                  .map((key) => [key, latest[key]]),
              ),
            },
      );
      return true;
    } catch (cause) {
      if (!controller.signal.aborted) setError(errorMessage(cause));
      return false;
    } finally {
      if (request.current === controller) {
        request.current = null;
        if (!controller.signal.aborted) setBusy(false);
      }
    }
  }
  const discard = () => {
    if (!busy) {
      setDraft(data ?? null);
      setError('');
    }
  };
  useSettingsDraft('notifications', { changes, busy, save, discard });
  if (!data || !draft || !format)
    return loading ? (
      <Loading />
    ) : (
      <Notice>
        {loadError || 'Quiet hours could not be loaded.'}
        <Button variant="ghost" size="sm" onClick={() => void refresh()}>
          Try again
        </Button>
      </Notice>
    );
  return (
    <section className="account-region">
      <SettingRow
        title="Automatic preparation"
        titleId={`${id}-preparation`}
        hint="Prepare useful work from app changes. Spends from a $5 monthly allowance by default. Change it in Usage. Turning this off also pauses automatic email checks."
        extra={
          !draft.proactivePaused &&
          unpriced && (
            <Notice kind="info">
              {unpriced} has no price, so automatic preparation can't stay within its allowance and
              doesn't run. Choose a priced model in Models.
            </Notice>
          )
        }
      >
        <Switch
          checked={!draft.proactivePaused}
          aria-labelledby={`${id}-preparation`}
          disabled={busy}
          onCheckedChange={(enabled) => setDraft({ ...draft, proactivePaused: !enabled })}
        />
      </SettingRow>
      <SettingRow
        className="account-quiet-hours"
        title="Quiet hours"
        titleId={`${id}-heading`}
        hint="Pause routine preparation and notifications during these hours."
        extra={
          <>
            <div
              className="account-quiet-times"
              data-cycle={usesTwelveHourClock(format) ? 'h12' : 'h23'}
            >
              <TimePicker
                id={`${id}-start`}
                label="From"
                format={format}
                value={draft.quietStart}
                savedValue={data.quietStart}
                changed={draft.quietStart !== data.quietStart}
                disabled={busy || !draft.quietHoursEnabled}
                onChange={(quietStart) => setDraft({ ...draft, quietStart })}
              />
              <TimePicker
                id={`${id}-end`}
                label="Until"
                format={format}
                value={draft.quietEnd}
                savedValue={data.quietEnd}
                changed={draft.quietEnd !== data.quietEnd}
                disabled={busy || !draft.quietHoursEnabled}
                onChange={(quietEnd) => setDraft({ ...draft, quietEnd })}
              />
            </div>
            {error && <Notice>{error}</Notice>}
          </>
        }
      >
        <Switch
          checked={draft.quietHoursEnabled}
          aria-labelledby={`${id}-heading`}
          disabled={busy}
          onCheckedChange={(quietHoursEnabled) => setDraft({ ...draft, quietHoursEnabled })}
        />
      </SettingRow>
    </section>
  );
}
