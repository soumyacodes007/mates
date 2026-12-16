import { useEffect, useRef, useState } from 'react';
import { Button, Notice } from '../components/ui';
import { LineIcon } from '../components/line-icons';
import { usePageData } from '../hooks/use-page-data';
import { api, errorMessage } from '../lib/api';
import { formatTime } from '../lib/date-format';
import type { AgentProfile } from '../lib/agents';

type SandboxStatus = {
  configured: boolean;
  sandboxes: {
    scopeKey: string;
    provider: string;
    observedState: string;
    activeRuns: number;
    lastActivityAt: string;
  }[];
};

const keys = ['Enter', 'Backspace', 'Tab', 'Escape'] as const;

export function CloudComputerPage({ agent }: { agent: AgentProfile }) {
  const scopeKey = `agent:${agent.id}`;
  const status = usePageData<SandboxStatus>('/api/sandboxes');
  const sandbox = status.data?.sandboxes.find((item) => item.scopeKey === scopeKey);
  const [watching, setWatching] = useState(false);
  const [control, setControl] = useState(false);
  const [screen, setScreen] = useState('');
  const [updated, setUpdated] = useState<Date | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const image = useRef<HTMLImageElement>(null);
  const cua = (body: Record<string, unknown>) =>
    api<Record<string, unknown>>(`/api/sandboxes/${encodeURIComponent(scopeKey)}/cua`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
  const act = async (work: () => Promise<unknown>, failure: string) => {
    setBusy(true);
    setError('');
    try {
      await work();
    } catch (cause) {
      setError(`${failure}: ${errorMessage(cause)}`);
    } finally {
      setBusy(false);
      void status.refresh();
    }
  };

  useEffect(() => {
    if (!watching) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const frame = async () => {
      if (!document.hidden) {
        try {
          const shot = await api<{ mimeType: string; dataBase64: string }>(
            `/api/sandboxes/${encodeURIComponent(scopeKey)}/cua`,
            { method: 'POST', body: JSON.stringify({ op: 'screenshot' }) },
          );
          if (stopped) return;
          setScreen(`data:${shot.mimeType};base64,${shot.dataBase64}`);
          setUpdated(new Date());
        } catch (cause) {
          if (stopped) return;
          setError(`The screen couldn’t be read: ${errorMessage(cause)}`);
          setWatching(false);
          setControl(false);
          return;
        }
      }
      if (!stopped) timer = setTimeout(() => void frame(), 1500);
    };
    void frame();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [watching, scopeKey]);

  const point = (event: React.MouseEvent<HTMLImageElement>) => {
    const target = image.current;
    if (!target) return null;
    const box = target.getBoundingClientRect();
    return {
      x: Math.round(((event.clientX - box.left) / box.width) * target.naturalWidth),
      y: Math.round(((event.clientY - box.top) / box.height) * target.naturalHeight),
    };
  };
  const state = sandbox?.observedState ?? 'stopped';

  if (status.data && !status.data.configured)
    return (
      <div className="agent-page">
        <div className="agent-page-body">
          <div className="empty-state">
            <h1>No cloud computer is set up.</h1>
            <p>Add Daytona or Boat keys on the server to give agents their own computer.</p>
          </div>
        </div>
      </div>
    );

  return (
    <div className="agent-page cloud-computer">
      <header className="cloud-computer-bar">
        <span className="cloud-computer-state" data-state={state}>
          <i />
          {state === 'running'
            ? sandbox?.activeRuns
              ? `${agent.name} is using it`
              : 'Awake'
            : state === 'starting'
              ? 'Waking up…'
              : 'Asleep'}
        </span>
        {sandbox && <span className="cloud-computer-provider">{sandbox.provider}</span>}
        <span className="cloud-computer-actions">
          {state === 'running' ? (
            <Button
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={() => {
                setWatching(false);
                setControl(false);
                void act(
                  () =>
                    api('/api/sandboxes/sleep', {
                      method: 'POST',
                      body: JSON.stringify({ scopeKey }),
                    }),
                  'The computer couldn’t sleep',
                );
              }}
            >
              Sleep
            </Button>
          ) : (
            <Button
              variant="secondary"
              size="sm"
              disabled={busy}
              onClick={() =>
                void act(
                  () =>
                    api('/api/sandboxes/wake', {
                      method: 'POST',
                      body: JSON.stringify({ scopeKey }),
                    }),
                  'The computer couldn’t wake up',
                )
              }
            >
              Wake
            </Button>
          )}
          <Button
            variant={watching ? 'secondary' : 'ghost'}
            size="sm"
            aria-pressed={watching}
            disabled={state !== 'running'}
            onClick={() => {
              setWatching(!watching);
              if (watching) setControl(false);
            }}
          >
            {watching ? 'Hide screen' : 'Show screen'}
          </Button>
          <Button
            variant={control ? 'default' : 'outline'}
            size="sm"
            aria-pressed={control}
            disabled={!watching || !screen}
            onClick={() => setControl(!control)}
          >
            {control ? 'Give back control' : 'Take control'}
          </Button>
        </span>
      </header>
      {error && <Notice>{error}</Notice>}
      <div className="cloud-computer-body">
        {watching && screen ? (
          <img
            ref={image}
            src={screen}
            alt={`${agent.name}’s cloud computer`}
            draggable={false}
            className={control ? 'is-controlled' : undefined}
            onClick={(event) => {
              const at = control && point(event);
              if (at)
                void act(() => cua({ op: 'click', ...at }), 'The click didn’t reach the computer');
            }}
            onDoubleClick={(event) => {
              const at = control && point(event);
              if (at)
                void act(
                  () => cua({ op: 'double_click', ...at }),
                  'The double click didn’t reach the computer',
                );
            }}
            onWheel={(event) => {
              const at = control && point(event);
              if (at)
                void act(
                  () => cua({ op: 'scroll', ...at, direction: event.deltaY < 0 ? 'up' : 'down' }),
                  'The scroll didn’t reach the computer',
                );
            }}
          />
        ) : (
          <div className="screen-empty">
            <LineIcon name="monitor" size={24} />
            <p>
              {state === 'running'
                ? watching
                  ? 'Opening the screen…'
                  : `Show the screen to watch ${agent.name} work.`
                : `${agent.name}’s computer is asleep. It wakes when ${agent.name} needs it.`}
            </p>
          </div>
        )}
      </div>
      {control && (
        <form
          className="cloud-computer-type"
          onSubmit={(event) => {
            event.preventDefault();
            if (!text) return;
            const value = text;
            void act(
              () => cua({ op: 'type', text: value }),
              'The text didn’t reach the computer',
            ).then(() => setText(''));
          }}
        >
          <input
            aria-label="Type on the cloud computer"
            placeholder="Type here, then press Send"
            value={text}
            autoComplete="off"
            onChange={(event) => setText(event.target.value)}
          />
          <Button type="submit" size="sm" disabled={!text || busy}>
            Send
          </Button>
          {keys.map((key) => (
            <Button
              key={key}
              type="button"
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={() =>
                void act(() => cua({ op: 'key', keys: key }), 'The key didn’t reach the computer')
              }
            >
              {key}
            </Button>
          ))}
        </form>
      )}
      {watching && updated && (
        <p className="cloud-computer-caption">
          {control
            ? `You have control. ${agent.name} can still act, so watch the screen.`
            : `Updated ${formatTime(updated, undefined, { seconds: true })}`}
        </p>
      )}
    </div>
  );
}
