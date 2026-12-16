import { useState } from 'react';
import type { ProactiveIssue } from '../../shared/proactivity';
import { ActionMenu, ActionMenuItem } from '../components/action-menu';
import { LineIcon } from '../components/line-icons';
import { Button, Loading, Notice } from '../components/ui';
import { usePageData } from '../hooks/use-page-data';
import { api, errorMessage } from '../lib/api';
import { safeMessageLink } from '../lib/message-links';
import { formatDateTime, useDateFormat } from '../lib/date-format';
import './prepared.css';

type Control =
  | { action: 'handled' | 'dismiss' | 'useful' | 'not_useful' }
  | { action: 'snooze'; minutes: number };

const snoozes = [
  { minutes: 60, label: 'For an hour' },
  { minutes: 1440, label: 'Until tomorrow' },
  { minutes: 10080, label: 'For a week' },
];

export function PreparedWork({ id, onAsk }: { id: string; onAsk?(text: string): void }) {
  const { data, error, refresh, update } = usePageData<ProactiveIssue>(`/api/prepared/${id}`);
  const format = useDateFormat();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  async function change(control: Control) {
    setBusy(true);
    setFailure('');
    try {
      const issue = await api<ProactiveIssue>(`/api/prepared/${encodeURIComponent(id)}/control`, {
        method: 'POST',
        body: JSON.stringify(control),
      });
      update(() => issue);
    } catch (cause) {
      setFailure(`Could not update this prepared work. ${errorMessage(cause)}`);
      void refresh();
    } finally {
      setBusy(false);
    }
  }
  const open = data?.state === 'open' || data?.state === 'offered';
  const snoozed =
    open && data?.snoozedUntil && Date.parse(data.snoozedUntil) > Date.now()
      ? data.snoozedUntil
      : null;
  return (
    <div className="content-page secondary-page prepared-work" data-analytics-private>
      {error ? (
        <>
          <Notice>This prepared work is unavailable.</Notice>
          <Button variant="outline" onClick={() => void refresh()}>
            Try again
          </Button>
        </>
      ) : !data ? (
        <Loading />
      ) : (
        <>
          <header className="page-heading prepared-work-heading">
            <h1 className="page-title">{data.title}</h1>
            <p className="prepared-work-time">
              Last updated{' '}
              <time dateTime={data.updatedAt}>
                {formatDateTime(data.updatedAt, format, { weekday: true })}
              </time>
            </p>
          </header>
          {(data.state === 'resolved' || data.state === 'dismissed') && (
            <Notice kind="info">
              {data.state === 'resolved'
                ? 'This matter is resolved.'
                : 'You dismissed this matter.'}
            </Notice>
          )}
          {snoozed && (
            <Notice kind="info">
              Snoozed until {formatDateTime(snoozed, format, { weekday: true })}. Mates won’t bring
              it up before then.
            </Notice>
          )}
          <section aria-label="Prepared result">
            <div className="prepared-work-draft">{data.draft}</div>
          </section>
          {data.unknowns.length > 0 && (
            <section className="prepared-work-notes">
              <h2>Needs checking</h2>
              <ul>
                {data.unknowns.map((unknown, index) => (
                  <li key={index}>{unknown}</li>
                ))}
              </ul>
            </section>
          )}
          <section className="prepared-work-sources">
            <h2>Sources</h2>
            <ul>
              {data.sources.map((source) => {
                const link = source.url
                  ? safeMessageLink(source.url, window.location.origin)
                  : null;
                return (
                  <li key={`${source.sourceId}:${source.id}`}>
                    {link?.kind === 'external' ? (
                      <a href={link.href} target="_blank" rel="noreferrer">
                        {source.label}
                      </a>
                    ) : (
                      source.label
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
          {failure && <Notice>{failure}</Notice>}
          <div className="prepared-work-actions" aria-busy={busy}>
            {open && onAsk && (
              <Button
                size="sm"
                disabled={busy}
                onClick={() =>
                  onAsk(
                    `Help me act on the prepared work ${JSON.stringify(data.title)}. Show me what you would send or do, and ask me before anything leaves Mates.`,
                  )
                }
              >
                Ask Mates to act on it
              </Button>
            )}
            {open && (
              <>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => void change({ action: 'handled' })}
                >
                  <LineIcon name="check" size={14} />
                  Mark handled
                </Button>
                <ActionMenu
                  label="Snooze"
                  disabled={busy}
                  trigger={
                    <Button size="sm" variant="ghost">
                      Snooze
                      <LineIcon name="chev" size={14} />
                    </Button>
                  }
                >
                  {(close) =>
                    snoozes.map((snooze) => (
                      <ActionMenuItem
                        key={snooze.minutes}
                        onClick={() => {
                          close();
                          void change({ action: 'snooze', minutes: snooze.minutes });
                        }}
                      >
                        {snooze.label}
                      </ActionMenuItem>
                    ))
                  }
                </ActionMenu>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => void change({ action: 'dismiss' })}
                >
                  Dismiss
                </Button>
              </>
            )}
            <span className="prepared-work-feedback" role="group" aria-label="Was this useful?">
              {(['useful', 'not_useful'] as const).map((value) => (
                <Button
                  key={value}
                  size="sm"
                  variant="ghost"
                  disabled={busy}
                  aria-pressed={data.feedback === value}
                  onClick={() => void change({ action: value })}
                >
                  {value === 'useful' ? 'Useful' : 'Not useful'}
                </Button>
              ))}
            </span>
          </div>
        </>
      )}
    </div>
  );
}
