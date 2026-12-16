import { useEffect, useState } from 'react';
import { usePageData } from '../hooks/use-page-data';
import { useAgents } from '../lib/agents';
import { api, errorMessage } from '../lib/api';
import { formatDateTime, useDateFormat } from '../lib/date-format';
import { SettingRow } from './setting-row';
import { Button, Input, Notice, Switch } from './ui';

type PhoneSettings =
  | { available: false }
  | {
      available: true;
      connected: boolean;
      lastEventAt: string | null;
      ownerNumbers: string[];
      agentId: string | null;
      strangerTools: string[];
    };

const path = '/api/agentphone/settings';
const message = 'agent_send_message';

export function PhoneCallSettings() {
  const dateFormat = useDateFormat();
  const page = usePageData<PhoneSettings>(path);
  const { agents } = useAgents();
  const [numbers, setNumbers] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const data = page.data;
  const saved = data?.available ? data.ownerNumbers.join(', ') : '';
  useEffect(() => setNumbers(saved), [saved]);

  if (!data) return null;
  if (!data.available)
    return (
      <section className="settings-group">
        <p className="settings-group-note">
          Phone calls work in a source install or on a self-hosted server, not in the desktop app.
        </p>
      </section>
    );

  const current = data;
  async function save(
    change: Partial<Pick<typeof current, 'ownerNumbers' | 'agentId' | 'strangerTools'>>,
  ) {
    setBusy(true);
    setError('');
    try {
      const next = await api<PhoneSettings>(path, {
        method: 'PUT',
        body: JSON.stringify({
          ownerNumbers: current.ownerNumbers,
          agentId: current.agentId,
          strangerTools: current.strangerTools,
          ...change,
        }),
      });
      page.update(() => next);
    } catch (cause) {
      setError(`The phone settings couldn’t be saved: ${errorMessage(cause)}`);
    } finally {
      setBusy(false);
    }
  }

  const typed = numbers
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  const live = agents.filter((agent) => !agent.archivedAt);

  return (
    <>
      <section className="settings-group">
        <h3 className="settings-group-title">AgentPhone server</h3>
        <div className="account-region">
          <SettingRow
            title="Connection"
            hint={
              current.connected
                ? current.lastEventAt
                  ? `Last call update ${formatDateTime(current.lastEventAt, dateFormat)}.`
                  : 'Ready. No calls yet.'
                : 'Set AGENTPHONE_WEBHOOK_SECRET on this server and on AgentPhone, then restart.'
            }
          >
            <span className={current.connected ? 'phone-status' : 'phone-status phone-status-off'}>
              {current.connected ? 'Connected' : 'Not set up'}
            </span>
          </SettingRow>
        </div>
      </section>
      <section className="settings-group">
        <h3 className="settings-group-title">Calls</h3>
        <div className="account-region">
          <SettingRow
            title="Your phone numbers"
            hint="A call from one of these numbers is treated as you. Separate numbers with commas. A 10-digit number is read as +91."
            extra={
              typed.join(', ') !== saved && (
                <div className="phone-numbers-actions">
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={busy}
                    onClick={() => setNumbers(saved)}
                  >
                    Cancel
                  </Button>
                  <Button
                    size="sm"
                    disabled={busy}
                    onClick={() => void save({ ownerNumbers: typed })}
                  >
                    Save numbers
                  </Button>
                </div>
              )
            }
          >
            <Input
              className="phone-numbers-input"
              aria-label="Your phone numbers"
              inputMode="tel"
              placeholder="+91 98765 43210"
              value={numbers}
              disabled={busy}
              onChange={(event) => setNumbers(event.target.value)}
            />
          </SettingRow>
          <SettingRow
            title="Agent that answers"
            hint="This agent answers calls and reports on them in its chat."
          >
            <select
              className="settings-select"
              aria-label="Agent that answers"
              value={current.agentId ?? ''}
              disabled={busy}
              onChange={(event) => void save({ agentId: event.target.value || null })}
            >
              <option value="">Main agent</option>
              {live
                .filter((agent) => !agent.isDefault)
                .map((agent) => (
                  <option key={agent.id} value={agent.id}>
                    {agent.name}
                  </option>
                ))}
            </select>
          </SettingRow>
          <SettingRow
            title="Messages from other callers"
            hint="Let people who aren’t you, including people your agent calls, leave up to 3 messages per call. The agent reports them to you and never acts on them alone."
          >
            <Switch
              checked={current.strangerTools.includes(message)}
              disabled={busy}
              aria-label="Messages from other callers"
              onCheckedChange={(on) => void save({ strangerTools: on ? [message] : [] })}
            />
          </SettingRow>
        </div>
        <p className="settings-group-note">
          Caller IDs can be faked, so nothing said on a call counts as your instruction, even from
          your own number.
        </p>
        {error && <Notice onDismiss={() => setError('')}>{error}</Notice>}
      </section>
    </>
  );
}
