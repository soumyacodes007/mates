import { useState } from 'react';
import type { Schedule } from '../../shared/contracts';
import { api, errorMessage } from '../lib/api';
import { useAgents } from '../lib/agents';
import { pageDataCache } from '../lib/page-data-cache';

export function ScheduleAgent({ schedule }: { schedule: Schedule }) {
  const { agents } = useAgents();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (agents.length < 2) return null;
  const main = agents.find((agent) => agent.isDefault);
  return (
    <span className="schedule-agent">
      <select
        className="settings-select"
        aria-label={`Agent that runs ${schedule.title}`}
        value={schedule.agentId ?? main?.id ?? ''}
        disabled={busy}
        onChange={async (event) => {
          setBusy(true);
          setError('');
          try {
            const result = await api<Schedule>(
              `/api/schedules/${encodeURIComponent(schedule.id)}/agent`,
              { method: 'PUT', body: JSON.stringify({ agentId: event.target.value }) },
            );
            pageDataCache.update<Schedule[]>(
              '/api/schedules',
              (items) => items?.map((item) => (item.id === result.id ? result : item)) ?? items,
            );
          } catch (cause) {
            setError(`The agent couldn’t be changed: ${errorMessage(cause)}`);
          } finally {
            setBusy(false);
          }
        }}
      >
        {agents.map((agent) => (
          <option key={agent.id} value={agent.id}>
            Runs as {agent.name}
          </option>
        ))}
      </select>
      {error && (
        <span className="schedule-agent-error" role="alert">
          {error}
        </span>
      )}
    </span>
  );
}
