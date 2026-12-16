import type { Pool } from 'pg';
import type { MailboxDelivery } from '../shared/multi-agent.ts';
import type { AgentsService } from './agents.ts';
import type { MailboxService } from './mailbox.ts';
import type { SandboxLifecycle } from './sandbox-lifecycle.ts';

export interface AgentTurnLauncher {
  launch(input: {
    delivery: MailboxDelivery;
    agentId: string;
    threadId: string;
    prompt: string;
    senderKind: MailboxDelivery['senderKind'];
    channelTaskId: string | null;
  }): Promise<string | null>;
}

export function createAgentRunner(options: {
  pool: Pool;
  ownerId: string;
  agents: AgentsService;
  mailbox: MailboxService;
  sandboxLifecycle?: SandboxLifecycle;
  launcher: AgentTurnLauncher;
}) {
  const { pool, ownerId, agents, mailbox, sandboxLifecycle, launcher } = options;
  const activeDrains = new Set<string>();

  async function drainAgent(agentId: string): Promise<MailboxDelivery | null> {
    if (activeDrains.has(agentId)) return null;
    activeDrains.add(agentId);
    try {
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
          threadId: claimed.threadId,
          prompt: claimed.text,
          senderKind: claimed.senderKind,
          channelTaskId: claimed.channelTaskId,
        });
        if (!turnId) {
          await mailbox.complete(claimed.id, 'cancelled');
          return claimed;
        }
        await pool.query(
          `UPDATE mailbox_deliveries SET turn_id=$3, updated_at=now() WHERE owner_id=$1 AND id=$2`,
          [ownerId, claimed.id, turnId],
        );
        await pool.query(
          `UPDATE turns SET agent_id=$3, channel_task_id=$4 WHERE owner_id=$1 AND id=$2`,
          [ownerId, turnId, agent.id, claimed.channelTaskId],
        );
        if (claimed.channelTaskId) {
          await pool.query(`UPDATE channel_tasks SET turn_id=$3 WHERE owner_id=$1 AND id=$2`, [
            ownerId,
            claimed.channelTaskId,
            turnId,
          ]);
        }
        return claimed;
      } catch (error) {
        await mailbox.complete(claimed.id, 'cancelled');
        throw error;
      }
    } finally {
      activeDrains.delete(agentId);
    }
  }

  async function onTurnFinished(turnId: string, succeeded: boolean) {
    const { rows } = await pool.query<{ id: string; recipient_agent_id: string }>(
      `SELECT id, recipient_agent_id FROM mailbox_deliveries
       WHERE owner_id=$1 AND turn_id=$2 AND status='running' LIMIT 1`,
      [ownerId, turnId],
    );
    const match = rows[0];
    if (!match) return;
    await mailbox.complete(match.id, succeeded ? 'done' : 'cancelled');
    try {
      if (succeeded) await mailbox.relayReply(turnId);
    } finally {
      await drainAgent(match.recipient_agent_id);
    }
  }

  return {
    drainAgent,
    onTurnFinished,
  };
}

export type AgentRunner = ReturnType<typeof createAgentRunner>;
