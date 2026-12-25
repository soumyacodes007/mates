import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import { cancellationTransaction } from './db.ts';
import { abortTurns, cancelTurns, lockOpenThread, lockThread } from './thread.ts';
import type { AgentsService } from './agents.ts';
import type { ChannelTasksService } from './channel-tasks.ts';

const fail = (message: string, statusCode: number): never => {
  throw Object.assign(new Error(message), { statusCode });
};

export function createAgentControl(options: {
  pool: Pool;
  ownerId: string;
  agents: AgentsService;
  channelTasks: ChannelTasksService;
  refresh(): void;
  clearBrowsers?(sessionIds: string[]): Promise<void>;
  release?(agentId: string): Promise<void>;
}) {
  const { pool, ownerId, agents, channelTasks } = options;

  async function stop(agentId: string | null) {
    const targets = agentId
      ? [(await agents.get(z.uuid().parse(agentId))) ?? fail('Agent not found.', 404)]
      : await agents.list();
    const ids = targets.map((agent) => agent.id);
    const threads = await pool.query<{ id: string }>(
      `SELECT id FROM threads WHERE owner_id=$1 AND archived_at IS NULL
         AND ((kind='agent_dm' AND agent_id=ANY($2::uuid[])) OR (kind='primary' AND $3::boolean))`,
      [ownerId, ids, targets.some((agent) => agent.isDefault)],
    );
    const threadIds = threads.rows.map((row) => row.id);
    const roots = await pool.query<{ root_task_id: string }>(
      `SELECT DISTINCT root_task_id FROM channel_tasks
       WHERE owner_id=$1 AND status IN ('queued','blocked','running','waiting')
         AND ($2::boolean OR assignee_agent_id=ANY($3::uuid[]))`,
      [ownerId, agentId === null, ids],
    );
    for (const { root_task_id } of roots.rows) await channelTasks.cancelTree(root_task_id);
    const stopped = await cancellationTransaction(async (client) => {
      const open: string[] = [];
      for (const threadId of threadIds)
        if (await lockOpenThread(client, threadId, ownerId)) open.push(threadId);
      const dropped = await client.query<{ channel_task_id: string | null }>(
        `UPDATE mailbox_deliveries SET status='cancelled', updated_at=now()
         WHERE owner_id=$1 AND recipient_agent_id=ANY($2::uuid[]) AND status IN ('queued','running')
         RETURNING channel_task_id`,
        [ownerId, ids],
      );
      const turnIds: string[] = [];
      const browsers: string[] = [];
      for (const threadId of open) {
        const cancelled = await cancelTurns(client, threadId);
        turnIds.push(...cancelled.ids);
        browsers.push(...cancelled.browsers);
      }
      const tasks = new Set(dropped.rows.flatMap((row) => row.channel_task_id ?? []));
      return { turnIds, browsers, tasks };
    }, pool);
    abortTurns(stopped.turnIds);
    for (const taskId of stopped.tasks) await channelTasks.cancelTree(taskId);
    if (stopped.browsers.length) await options.clearBrowsers?.(stopped.browsers).catch(() => {});
    options.refresh();
    return { stoppedAgents: ids.length, stoppedRoomTasks: roots.rows.length + stopped.tasks.size };
  }

  async function newChat(agentId: string) {
    const agent = (await agents.get(z.uuid().parse(agentId))) ?? fail('Agent not found.', 404);
    if (agent.isDefault) fail('Start a new chat with your main agent from the main chat.', 400);
    const threadId = await cancellationTransaction(async (client) => {
      const current = await agents.ensureDmThread(agent.id, client);
      await lockThread(client, ownerId, current);
      const busy = await client.query(
        `SELECT 1 FROM turns WHERE owner_id=$1 AND thread_id=$2 AND status IN ('queued','running','waiting')
         UNION ALL
         SELECT 1 FROM mailbox_deliveries WHERE owner_id=$1 AND recipient_agent_id=$3 AND status IN ('queued','running')
         UNION ALL
         SELECT 1 FROM tasks t JOIN turns u ON u.id=t.turn_id AND u.owner_id=t.owner_id
         WHERE t.owner_id=$1 AND u.thread_id=$2 AND t.state='open'
         LIMIT 1`,
        [ownerId, current, agent.id],
      );
      if (busy.rowCount)
        fail(`${agent.name} is still working. Stop it or wait before starting a new chat.`, 409);
      await client.query(
        'UPDATE threads SET archived_at=now(),updated_at=now() WHERE id=$1 AND owner_id=$2',
        [current, ownerId],
      );
      return agents.ensureDmThread(agent.id, client);
    }, pool);
    options.refresh();
    return { threadId };
  }

  async function remove(agentId: string) {
    const agent = (await agents.get(z.uuid().parse(agentId))) ?? fail('Agent not found.', 404);
    if (agent.isDefault) fail('The default agent cannot be deleted.', 400);
    await stop(agent.id);
    await options.release?.(agent.id);
    await agents.remove(agent.id);
  }

  function registerRoutes(app: FastifyInstance) {
    app.delete<{ Params: { id: string } }>('/api/agents/:id', async (request, reply) => {
      await remove(request.params.id);
      return reply.code(204).send();
    });
    app.post('/api/agents/stop', async () => stop(null));
    app.post<{ Params: { id: string } }>('/api/agents/:id/stop', async (request) =>
      stop(request.params.id),
    );
    app.post<{ Params: { id: string } }>('/api/agents/:id/new-chat', async (request) =>
      newChat(request.params.id),
    );
  }

  return { stop, newChat, remove, registerRoutes };
}
