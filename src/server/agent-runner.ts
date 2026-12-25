import type { Pool, PoolClient } from 'pg';
import type { MailboxDelivery } from '../shared/multi-agent.ts';
import type { AgentsService } from './agents.ts';
import type { MailboxService } from './mailbox.ts';
import type { SandboxLifecycle } from './sandbox-lifecycle.ts';
import { requestTurnsSql } from './turn-chain.ts';

export type TurnOutcome = 'succeeded' | 'waiting' | 'stopped';

export interface AgentTurnLauncher {
  launch(input: {
    delivery: MailboxDelivery;
    agentId: string;
    assign(client: PoolClient, turnId: string): Promise<void>;
  }): Promise<string | null>;
}

export function createAgentRunner(options: {
  pool: Pool;
  ownerId: string;
  agents: AgentsService;
  mailbox: MailboxService;
  sandboxLifecycle?: SandboxLifecycle;
  launcher: AgentTurnLauncher;
  finish?: (turnId: string, outcome: TurnOutcome) => Promise<void>;
  retryMs?: number;
}) {
  const { pool, ownerId, agents, mailbox, sandboxLifecycle, launcher, retryMs = 30_000 } = options;
  const activeDrains = new Map<string, { again: boolean }>();
  const retries = new Map<string, NodeJS.Timeout>();
  const retryDelays = new Map<string, number>();

  async function startNext(agentId: string): Promise<MailboxDelivery | null> {
    const agent = await agents.get(agentId);
    if (!agent || agent.archivedAt) return null;
    const claimed = await mailbox.claimNext(agentId);
    if (!claimed) return null;

    if (sandboxLifecycle && (agent.sandboxMode === 'daytona' || agent.sandboxMode === 'boat')) {
      void sandboxLifecycle.preWarm(`agent:${agent.id}`, agent.sandboxMode).catch(() => {});
    }

    try {
      const turnId = await launcher.launch({
        delivery: claimed,
        agentId: agent.id,
        assign: async (client, id) => {
          const assigned = await client.query(
            `UPDATE mailbox_deliveries SET turn_id=$3, updated_at=now()
             WHERE owner_id=$1 AND id=$2 AND status='running'`,
            [ownerId, claimed.id, id],
          );
          if (!assigned.rowCount)
            throw Object.assign(new Error('This message was cancelled before it started.'), {
              statusCode: 409,
            });
          if (claimed.channelTaskId)
            await client.query(`UPDATE channel_tasks SET turn_id=$3 WHERE owner_id=$1 AND id=$2`, [
              ownerId,
              claimed.channelTaskId,
              id,
            ]);
        },
      });
      if (!turnId) await mailbox.complete(claimed.id, 'cancelled');
      return claimed;
    } catch (error) {
      if ((error as { statusCode?: number }).statusCode)
        await mailbox.complete(claimed.id, 'cancelled');
      else await mailbox.release(claimed.id);
      throw error;
    }
  }

  function retryLater(agentId: string) {
    if (retries.has(agentId)) return;
    const wait = retryDelays.get(agentId) ?? retryMs;
    retryDelays.set(agentId, Math.min(wait * 2, retryMs * 20));
    retries.set(
      agentId,
      setTimeout(() => {
        retries.delete(agentId);
        void drainAgent(agentId).catch(() => {});
      }, wait).unref(),
    );
  }

  async function drainAgent(agentId: string): Promise<MailboxDelivery | null> {
    const active = activeDrains.get(agentId);
    if (active) {
      active.again = true;
      return null;
    }
    const drain = { again: false };
    activeDrains.set(agentId, drain);
    try {
      let claimed: MailboxDelivery | null;
      let failure: unknown;
      let first: MailboxDelivery | null = null;
      do {
        drain.again = false;
        failure = undefined;
        claimed = await startNext(agentId).catch((error: unknown) => {
          failure = error;
          return null;
        });
        first ??= claimed;
        if (failure && !(failure as { statusCode?: number }).statusCode) retryLater(agentId);
        else if (claimed) retryDelays.delete(agentId);
      } while (drain.again);
      if (failure && !first) throw failure;
      return first;
    } finally {
      activeDrains.delete(agentId);
    }
  }

  let sweeping = false;
  async function finishForgotten() {
    if (!options.finish || sweeping) return;
    sweeping = true;
    try {
      const { rows } = await pool.query<{ id: string; status: string }>(
        `SELECT u.id,u.status FROM mailbox_deliveries d
         JOIN turns u ON u.id=d.turn_id AND u.owner_id=d.owner_id
         WHERE d.owner_id=$1 AND d.status='running'
           AND u.status IN ('succeeded','failed','cancelled')
           AND u.finished_at<now()-interval '5 minutes'`,
        [ownerId],
      );
      for (const { id, status } of rows)
        await options.finish(id, status === 'succeeded' ? 'succeeded' : 'stopped');
    } finally {
      sweeping = false;
    }
  }

  async function onTurnFinished(turnId: string, outcome: TurnOutcome) {
    const { rows } = await pool.query<{ id: string }>(
      `${requestTurnsSql}
       SELECT id FROM mailbox_deliveries
       WHERE owner_id=$1 AND status='running' AND turn_id IN (SELECT id FROM line)`,
      [ownerId, turnId],
    );
    try {
      if (outcome === 'succeeded') await mailbox.relayReply(turnId);
    } finally {
      for (const { id } of rows)
        await mailbox.complete(id, outcome === 'stopped' ? 'cancelled' : 'done');
      const agent = (
        await pool.query<{ agent_id: string | null }>(
          `SELECT COALESCE(u.agent_id,th.agent_id) AS agent_id FROM turns u
           JOIN threads th ON th.id=u.thread_id AND th.owner_id=u.owner_id
           WHERE u.owner_id=$1 AND u.id=$2`,
          [ownerId, turnId],
        )
      ).rows[0]?.agent_id;
      if (agent) await drainAgent(agent);
    }
    await finishForgotten();
  }

  async function recover(finish: (turnId: string, outcome: TurnOutcome) => Promise<void>) {
    await pool.query(
      `UPDATE mailbox_deliveries SET status='queued', updated_at=now()
       WHERE owner_id=$1 AND status='running' AND turn_id IS NULL`,
      [ownerId],
    );
    const { rows } = await pool.query<{ id: string; status: string }>(
      `WITH RECURSIVE work(origin,id) AS (
         SELECT turn_id,turn_id FROM mailbox_deliveries
         WHERE owner_id=$1 AND status='running' AND turn_id IS NOT NULL
         UNION
         SELECT turn_id,turn_id FROM channel_tasks
         WHERE owner_id=$1 AND status='running' AND turn_id IS NOT NULL
         UNION
         SELECT w.origin,n.id FROM work w JOIN turns p ON p.id=w.id
         JOIN turns n ON n.parent_turn_id=p.id AND n.owner_id=p.owner_id AND n.session_id=p.session_id
       )
       SELECT DISTINCT ON (w.origin) u.id,u.status FROM work w JOIN turns u ON u.id=w.id
       ORDER BY w.origin,u.created_at DESC,u.id DESC`,
      [ownerId],
    );
    for (const { id, status } of rows)
      if (status !== 'queued' && status !== 'running')
        await finish(
          id,
          status === 'succeeded' ? 'succeeded' : status === 'waiting' ? 'waiting' : 'stopped',
        );
    const queued = await pool.query<{ id: string }>(
      `SELECT DISTINCT recipient_agent_id AS id FROM mailbox_deliveries
       WHERE owner_id=$1 AND status='queued'`,
      [ownerId],
    );
    for (const { id } of queued.rows) await drainAgent(id);
  }

  return {
    drainAgent,
    onTurnFinished,
    recover,
  };
}

export type AgentRunner = ReturnType<typeof createAgentRunner>;
