import { useState } from 'react';
import type { Connection, Schedule } from '../../shared/contracts';
import type { TrustView } from '../../shared/trust';
import type { AccountPreferences } from '../../shared/account';
import { savePreferences } from '../lib/preferences';
import { usePageData } from '../hooks/use-page-data';
import { api, apiResponse, errorMessage, responseError } from '../lib/api';
import { formatDateTime, useDateFormat } from '../lib/date-format';
import { exactMoney, money } from '../lib/money';
import { navigate } from '../lib/navigation';
import { LineIcon } from './line-icons';
import { SettingRow } from './setting-row';
import { Button, Notice } from './ui';

type Bypass = {
  id: string;
  scope: 'app' | 'routine' | 'timed' | 'global';
  targetId: string | null;
  expiresAt: string | null;
  createdAt: string;
};

const bypassPath = '/api/settings/approval-bypasses';

const alwaysAsk = [
  ['Paying, buying or moving money', 'card'],
  ['Deleting or removing anything', 'trash'],
  ['Signing in, saved passwords, codes and Vault', 'vault'],
  ['Changing these approval settings', 'shield'],
  ['Acting after a task has read both outside content and your private data', 'alert'],
] as const;

export function ApprovalSettings() {
  const dateFormat = useDateFormat();
  const trust = usePageData<TrustView>('/api/trust').data;
  const apps = (usePageData<Connection[]>('/api/apps').data ?? []).filter(
    (app) => app.status === 'connected',
  );
  const page = usePageData<{ bypasses: Bypass[] }>(bypassPath);
  const bypasses = page.data?.bypasses ?? [];
  const [confirmAll, setConfirmAll] = useState(false);
  const [app, setApp] = useState('');
  const routines = usePageData<Schedule[]>('/api/schedules').data ?? [];
  const [routine, setRoutine] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const savedRules = usePageData<AccountPreferences>('/api/preferences').data?.rules ?? '';
  const ruleLines = savedRules.split('\n');
  const rules = ruleLines.flatMap((line, index) =>
    line.trim() ? [{ index, text: line.trim().replace(/^[-*•]\s+/, '') }] : [],
  );
  const [ruleError, setRuleError] = useState('');
  const removeRule = async (index: number) => {
    setRuleError('');
    try {
      await savePreferences({
        rules: ruleLines
          .filter((_, line) => line !== index)
          .join('\n')
          .trim(),
      });
    } catch (cause) {
      setRuleError(`The rule couldn’t be removed: ${errorMessage(cause)}`);
    }
  };
  const everything = bypasses.find((item) => item.scope === 'global' || item.scope === 'timed');
  const run = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setError('');
    try {
      await work();
      await page.refresh();
    } catch (cause) {
      setError(`The approval setting couldn’t be changed: ${errorMessage(cause)}`);
    } finally {
      setBusy(false);
    }
  };
  const add = (body: Record<string, unknown>) =>
    run(() => api(bypassPath, { method: 'POST', body: JSON.stringify(body) }));
  const remove = (id: string) =>
    run(async () => {
      const response = await apiResponse(`${bypassPath}/${id}`, { method: 'DELETE' });
      if (!response.ok) throw await responseError(response);
    });
  const describe = (bypass: Bypass) => {
    const until = bypass.expiresAt
      ? `until ${formatDateTime(bypass.expiresAt, dateFormat)}`
      : 'until you turn it off';
    if (bypass.scope === 'app')
      return `${apps.find((item) => item.slug === bypass.targetId)?.name ?? bypass.targetId} actions, ${until}`;
    if (bypass.scope === 'routine')
      return `The routine “${routines.find((item) => item.id === bypass.targetId)?.title ?? 'a removed routine'}”, ${until}`;
    return `Everything that can skip, ${until}`;
  };
  const month = trust
    ? new Date(trust.month.start).toLocaleDateString(dateFormat.locale, {
        month: 'long',
        timeZone: dateFormat.timeZone,
      })
    : '';
  return (
    <>
      <section className="settings-group">
        <h3 className="settings-group-title">Spending</h3>
        <div className="account-region">
          <SettingRow title="Monthly limit" hint="At the limit, new requests pause.">
            <button type="button" className="settings-select" onClick={() => navigate('/usage')}>
              {trust?.limit ? exactMoney(trust.limit.monthlyUsd) : 'No limit'}
              <LineIcon name="chev" size={14} strokeWidth={2} />
            </button>
          </SettingRow>
          {trust?.preparation && (
            <SettingRow
              title="Monthly preparation allowance"
              hint="At the allowance, automatic preparation pauses."
            >
              <button type="button" className="settings-select" onClick={() => navigate('/usage')}>
                {exactMoney(trust.preparation.monthlyUsd)}
                <LineIcon name="chev" size={14} strokeWidth={2} />
              </button>
            </SettingRow>
          )}
        </div>
        {trust && (
          <p className="settings-group-note">
            Your usage is {money(trust.month.spentUsd)}
            {trust.limit ? ` of ${exactMoney(trust.limit.monthlyUsd)}` : ''} in {month}.
          </p>
        )}
      </section>
      <section className="settings-group">
        <h3 className="settings-group-title">Rules</h3>
        {rules.length > 0 && (
          <div className="account-region approval-rules">
            {rules.map((rule) => (
              <SettingRow key={rule.index} title={rule.text}>
                <button
                  type="button"
                  className="topbar-button"
                  aria-label={`Remove rule: ${rule.text}`}
                  onClick={() => void removeRule(rule.index)}
                >
                  <LineIcon name="x" size={14} />
                </button>
              </SettingRow>
            ))}
          </div>
        )}
        {ruleError && <Notice>{ruleError}</Notice>}
        <p className="settings-group-note">
          {rules.length
            ? 'Mates sets rules when you tell it in chat.'
            : 'Mates sets rules when you tell it in chat. You haven’t set any yet.'}
        </p>
      </section>
      <section className="settings-group">
        <h3 className="settings-group-title">Approval cards</h3>
        <div className="account-region">
          <SettingRow
            title="Skip approval cards"
            hint="Mates acts without a card when your message names exactly who or what it acts on. Skipping goes further: it also runs actions you didn’t ask for, including in routines. Payments, deletes, sign-ins and your own rules still ask."
          >
            {everything ? (
              <Button
                variant="secondary"
                size="sm"
                disabled={busy}
                onClick={() => remove(everything.id)}
              >
                Turn off
              </Button>
            ) : (
              <span className="approval-actions">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={busy}
                  onClick={() => add({ scope: 'timed', durationMinutes: 60 })}
                >
                  For 1 hour
                </Button>
                <Button
                  variant={confirmAll ? 'destructive' : 'ghost'}
                  size="sm"
                  disabled={busy}
                  onClick={() => {
                    if (!confirmAll) {
                      setConfirmAll(true);
                      return;
                    }
                    setConfirmAll(false);
                    void add({ scope: 'global' });
                  }}
                >
                  {confirmAll ? 'Yes, skip until I turn it off' : 'Until I turn it off'}
                </Button>
              </span>
            )}
          </SettingRow>
          <SettingRow title="Skip for one app" hint="Only actions in this app skip the card.">
            <span className="approval-actions">
              <select
                className="settings-select"
                aria-label="App"
                value={app}
                disabled={!apps.length || busy}
                onChange={(event) => setApp(event.target.value)}
              >
                <option value="">{apps.length ? 'Choose an app' : 'No connected apps'}</option>
                {apps.map((item) => (
                  <option key={item.slug} value={item.slug}>
                    {item.name}
                  </option>
                ))}
              </select>
              <Button
                variant="secondary"
                size="sm"
                disabled={!app || busy}
                onClick={() => void add({ scope: 'app', targetId: app }).then(() => setApp(''))}
              >
                Skip
              </Button>
            </span>
          </SettingRow>
          <SettingRow title="Skip for one routine" hint="Only this routine’s runs skip the card.">
            <span className="approval-actions">
              <select
                className="settings-select"
                aria-label="Routine"
                value={routine}
                disabled={!routines.length || busy}
                onChange={(event) => setRoutine(event.target.value)}
              >
                <option value="">{routines.length ? 'Choose a routine' : 'No routines'}</option>
                {routines.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.title}
                  </option>
                ))}
              </select>
              <Button
                variant="secondary"
                size="sm"
                disabled={!routine || busy}
                onClick={() =>
                  void add({ scope: 'routine', targetId: routine }).then(() => setRoutine(''))
                }
              >
                Skip
              </Button>
            </span>
          </SettingRow>
          {bypasses.map((bypass) => (
            <SettingRow key={bypass.id} title="Skipping now" hint={describe(bypass)}>
              <Button variant="ghost" size="sm" disabled={busy} onClick={() => remove(bypass.id)}>
                Turn off
              </Button>
            </SettingRow>
          ))}
        </div>
        {error && <Notice>{error}</Notice>}
      </section>
      <section className="settings-group">
        <h3 className="settings-group-title">Always asks</h3>
        <div className="account-region">
          {alwaysAsk.map(([label, icon]) => (
            <SettingRow
              key={label}
              title={
                <span className="approval-floor">
                  <LineIcon name={icon} size={16} />
                  {label}
                </span>
              }
            />
          ))}
        </div>
        <p className="settings-group-note">
          These show a card every time, even while skipping is on.
        </p>
      </section>
    </>
  );
}
