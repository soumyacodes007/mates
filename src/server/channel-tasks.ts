import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { Pool, PoolClient } from 'pg';
import { z } from 'zod';
import {
  maxChannelParallel,
  maxChannelReplies,
  maxChannelTaskDepth,
  maxChannelTransfers,
  type ChannelTask,
  type ChannelTaskKind,
  type ChannelTaskStatus,
} from '../shared/multi-agent.ts';
import type { AgentChannelsService } from './agent-channels.ts';
import type { MailboxService } from './mailbox.ts';
import { refuseCodeForAgents, stopTurns } from './mailbox.ts';
import { afterCommit, transaction } from './transaction.ts';
import { requestTurnsSql } from './turn-chain.ts';

const resourceList = z
  .array(z.string().trim().min(1).max(240))
  .max(16)
  .default([])
  .transform((items) => [...new Set(items.filter((item) => item.toLowerCase() !== 'none'))]);

const assignSchema = z
  .object({
    parentTaskId: z.uuid(),
    ownerAgentId: z.uuid(),
    recipientAgentId: z.uuid(),
    task: z.string().trim().min(1).max(16_000),
    expectedResult: z.string().trim().min(1).max(4_000).default('Complete the subtask and report.'),
    resources: resourceList,
    dependencies: z.array(z.uuid()).max(16).default([]),
  })
  .strict();

const transferSchema = z
  .object({
    taskId: z.uuid(),
    fromAgentId: z.uuid(),
    recipientAgentId: z.uuid(),
    task: z.string().trim().min(1).max(16_000),
    expectedResult: z.string().trim().min(1).max(4_000).default('Complete the task and report.'),
    resources: resourceList,
  })
  .strict();

const replySchema = z
  .object({
    taskId: z.uuid(),
    senderAgentId: z.uuid(),
    targetAgentId: z.uuid(),
    text: z.string().trim().min(1).max(2_000),
  })
  .strict();

const resultSchema = z
  .object({
    taskId: z.uuid(),
    agentId: z.uuid(),
    text: z.string().trim().min(1).max(32_000),
  })
  .strict();

interface TaskRow {
  id: string;
  channel_id: string;
  root_task_id: string;
  parent_task_id: string | null;
  owner_agent_id: string;
  assignee_agent_id: string;
  kind: string;
  depth: number;
  reply_count: number;
  task: string;
  expected_result: string;
  resources: string[];
  dependencies: string[];
  status: string;
  result_text: string | null;
  turn_id: string | null;
  created_at: Date;
  finished_at: Date | null;
  dismissed_at: Date | null;
}

const taskColumns = `id,channel_id,root_task_id,parent_task_id,owner_agent_id,assignee_agent_id,kind,depth,reply_count,task,expected_result,resources,dependencies,status,result_text,turn_id,created_at,finished_at,dismissed_at`;

function toTask(row: TaskRow): ChannelTask {
  return {
    id: row.id,
    channelId: row.channel_id,
    rootTaskId: row.root_task_id,
    parentTaskId: row.parent_task_id,
    ownerAgentId: row.owner_agent_id,
    assigneeAgentId: row.assignee_agent_id,
    kind: row.kind as ChannelTaskKind,
    depth: row.depth,
    replyCount: row.reply_count,
    task: row.task,
    expectedResult: row.expected_result,
    resources: row.resources ?? [],
    dependencies: row.dependencies ?? [],
    status: row.status as ChannelTaskStatus,
    resultText: row.result_text,
    turnId: row.turn_id,
    createdAt: row.created_at.toISOString(),
    finishedAt: row.finished_at ? row.finished_at.toISOString() : null,
    dismissedAt: row.dismissed_at ? row.dismissed_at.toISOString() : null,
  };
}

function fail(message: string, statusCode = 400): never {
  throw Object.assign(new Error(message), { statusCode });
}

const retryable = new Set(['40P01', '40001', '57P01']);

export function createChannelTasksService(options: {
  pool: Pool;
  ownerId: string;
  channels: AgentChannelsService;
  mailbox: MailboxService;
  onTaskChanged?: (channelId: string, taskId: string) => void;
  onAbortTurns?: (turnIds: string[]) => Promise<void>;
}) {
  const { pool, ownerId, channels, mailbox } = options;

  function assertParticipant(
    task: Pick<TaskRow, 'assignee_agent_id' | 'owner_agent_id'>,
    agentId: string,
  ) {
    if (task.assignee_agent_id !== agentId && task.owner_agent_id !== agentId)
      fail('Only an agent working on this task can do that.', 403);
  }

  async function assertMember(client: PoolClient, channelId: string, agentId: string) {
    const { rowCount } = await client.query(
      `SELECT 1 FROM agent_channel_members m JOIN agents a ON a.id=m.agent_id
       WHERE a.owner_id=$1 AND a.archived_at IS NULL AND m.channel_id=$2 AND m.agent_id=$3`,
      [ownerId, channelId, agentId],
    );
    if (!rowCount) fail('Recipient agent is not a member of this channel.', 400);
  }

  const isActive = (task: Pick<TaskRow, 'status'>) =>
    ['queued', 'blocked', 'running', 'waiting'].includes(task.status);

  function assertActive(task: Pick<TaskRow, 'status'>) {
    if (!isActive(task)) fail('This channel task has already ended.', 409);
  }

  async function commit<T>(work: (client: PoolClient) => Promise<T>, database?: PoolClient) {
    if (database) return work(database);
    for (let attempt = 1; ; attempt++)
      try {
        return await transaction(work, pool);
      } catch (error) {
        if (!retryable.has((error as { code?: string }).code ?? '') || attempt === 3) throw error;
      }
  }

  async function lockChannel(client: PoolClient, channelId: string) {
    await client.query(
      'SELECT 1 FROM agent_channels WHERE owner_id=$1 AND id=$2 FOR NO KEY UPDATE',
      [ownerId, channelId],
    );
  }

  async function lockTask(client: PoolClient, taskId: string): Promise<TaskRow> {
    const read = async (lock: string) =>
      (
        await client.query<TaskRow>(
          `SELECT ${taskColumns} FROM channel_tasks WHERE owner_id=$1 AND id=$2 ${lock}`,
          [ownerId, taskId],
        )
      ).rows[0] ?? fail('Channel task not found.', 404);
    await lockChannel(client, (await read('')).channel_id);
    return read('FOR UPDATE');
  }

  async function resumeParent(client: PoolClient, task: TaskRow, note: string) {
    if (!task.parent_task_id) return;
    const { rows } = await client.query<TaskRow>(
      `UPDATE channel_tasks SET status='running'
       WHERE owner_id=$1 AND id=$2 AND status='waiting' AND NOT EXISTS (
         SELECT 1 FROM channel_tasks sub WHERE sub.owner_id=$1 AND sub.parent_task_id=$2
           AND sub.status NOT IN ('done','failed','cancelled'))
       RETURNING ${taskColumns}`,
      [ownerId, task.parent_task_id],
    );
    if (!rows[0]) return;
    await mailbox.enqueue(
      rows[0].assignee_agent_id,
      {
        text: `Subtask ${task.id} ${note}`,
        senderKind: 'agent',
        senderAgentId: task.assignee_agent_id,
        channelTaskId: rows[0].id,
        threadId: await channels.ensureChannelThread(task.channel_id, client),
      },
      client,
    );
  }

  const changed = (client: PoolClient, task: Pick<TaskRow, 'id' | 'channel_id'>) =>
    afterCommit(client, () => options.onTaskChanged?.(task.channel_id, task.id));

  async function scheduleReady(channelId: string, client?: PoolClient): Promise<ChannelTask[]> {
    const validChannel = z.uuid().parse(channelId);
    const run = async (db: PoolClient) => {
      await lockChannel(db, validChannel);
      const threadId = await channels.ensureChannelThread(validChannel, db);
      const { rows } = await db.query<TaskRow>(
        `SELECT ${taskColumns} FROM channel_tasks
         WHERE owner_id=$1 AND channel_id=$2 AND status IN ('running','queued','blocked')
         ORDER BY created_at ASC FOR UPDATE`,
        [ownerId, validChannel],
      );
      const running = rows.filter((row) => row.status === 'running');
      const heldResources = new Set<string>(running.flatMap((row) => row.resources ?? []));
      let activeCount = running.length;
      const pending = rows.filter((row) => row.status === 'queued' || row.status === 'blocked');
      if (!pending.length) return [];

      const depIds = [...new Set(pending.flatMap((row) => row.dependencies ?? []))];
      const depStates = new Map<string, string>();
      if (depIds.length) {
        const { rows: deps } = await db.query<{ id: string; status: string }>(
          'SELECT id,status FROM channel_tasks WHERE owner_id=$1 AND id = ANY($2::uuid[])',
          [ownerId, depIds],
        );
        for (const dep of deps) depStates.set(dep.id, dep.status);
      }

      const started: ChannelTask[] = [];
      const dropped: TaskRow[] = [];
      for (const candidate of pending) {
        const deps = candidate.dependencies ?? [];
        const anyFailed = deps.some((depId) => {
          const state = depStates.get(depId);
          return state === 'failed' || state === 'cancelled';
        });
        if (anyFailed) {
          await db.query(
            `UPDATE channel_tasks SET status='cancelled', finished_at=now() WHERE owner_id=$1 AND id=$2`,
            [ownerId, candidate.id],
          );
          depStates.set(candidate.id, 'cancelled');
          dropped.push(candidate);
          continue;
        }
        const depsDone = deps.every((depId) => depStates.get(depId) === 'done');
        const candidateResources = candidate.resources ?? [];
        const resourceBusy = candidateResources.some((res) => heldResources.has(res));
        if (!depsDone || resourceBusy || activeCount >= maxChannelParallel) {
          if (candidate.status !== 'blocked') {
            await db.query(
              `UPDATE channel_tasks SET status='blocked' WHERE owner_id=$1 AND id=$2`,
              [ownerId, candidate.id],
            );
          }
          continue;
        }
        const { rows: updated } = await db.query<TaskRow>(
          `UPDATE channel_tasks SET status='running' WHERE owner_id=$1 AND id=$2 RETURNING ${taskColumns}`,
          [ownerId, candidate.id],
        );
        activeCount += 1;
        for (const res of candidateResources) heldResources.add(res);
        const launched = toTask(updated[0]!);
        started.push(launched);
        await mailbox.enqueue(
          launched.assigneeAgentId,
          {
            text: launched.expectedResult
              ? `${launched.task}\n\nExpected result: ${launched.expectedResult}`
              : launched.task,
            senderKind: launched.kind === 'root' ? 'owner' : 'agent',
            senderAgentId: launched.kind === 'root' ? null : launched.ownerAgentId,
            channelTaskId: launched.id,
            threadId,
          },
          db,
        );
      }
      for (const task of dropped)
        await resumeParent(db, task, 'was cancelled because a step it depends on did not finish.');
      for (const task of [...started, ...dropped])
        changed(db, { id: task.id, channel_id: validChannel });
      return started;
    };
    return commit(run, client);
  }

  async function postOwnerMessage(
    channelId: string,
    text: string,
    messageId: string = randomUUID(),
  ) {
    const channel = await channels.get(channelId);
    if (!channel || channel.archivedAt) fail('Channel not found.', 404);
    const recipients = await channels.resolveRecipients(channel.id, text);
    if (!recipients.length) fail('Channel has no active agents.', 400);
    const result = await commit(async (client) => {
      await lockChannel(client, channel.id);
      const threadId = await channels.ensureChannelThread(channel.id, client);
      const created: ChannelTask[] = [];
      const inserted = await client.query(
        `INSERT INTO messages(id,owner_id,role,text,thread_id,sender_kind)
         VALUES($1,$2,'user',$3,$4,'owner') ON CONFLICT (id) DO NOTHING`,
        [messageId, ownerId, text, threadId],
      );
      if (!inserted.rowCount) {
        const previous = await client.query(
          `SELECT 1 FROM messages WHERE id=$1 AND owner_id=$2 AND role='user' AND text=$3 AND thread_id=$4`,
          [messageId, ownerId, text, threadId],
        );
        if (!previous.rowCount)
          fail('This message ID is already in use. Send this as a new message.', 409);
        return { threadId, messageId, tasks: created };
      }
      for (const agentId of recipients) {
        const taskId = randomUUID();
        const { rows } = await client.query<TaskRow>(
          `INSERT INTO channel_tasks(
            id,owner_id,channel_id,root_task_id,owner_agent_id,assignee_agent_id,
            kind,depth,task,expected_result,status
           ) VALUES($1,$2,$3,$1,$4,$4,'root',0,$5,'Complete the requested work and report the result.','queued')
           RETURNING ${taskColumns}`,
          [taskId, ownerId, channel.id, agentId, text],
        );
        created.push(toTask(rows[0]!));
      }
      await scheduleReady(channel.id, client);
      return { threadId, messageId, tasks: created };
    });
    for (const task of result.tasks) options.onTaskChanged?.(channel.id, task.id);
    return result;
  }

  async function assign(raw: unknown, database?: PoolClient): Promise<ChannelTask> {
    const input = assignSchema.parse(raw);
    return commit(async (client) => {
      const parent = await lockTask(client, input.parentTaskId);
      assertActive(parent);
      if (parent.assignee_agent_id !== input.ownerAgentId)
        fail('Only the current task owner can assign subtasks.', 403);
      if (parent.depth >= maxChannelTaskDepth)
        fail(`Subtask nesting cannot exceed depth ${maxChannelTaskDepth}.`, 400);
      if (input.recipientAgentId === input.ownerAgentId)
        fail('Assign subtasks to a different channel member.', 400);
      await assertMember(client, parent.channel_id, input.recipientAgentId);
      if (input.dependencies.length) {
        const { rows: depRows } = await client.query<{ id: string }>(
          `SELECT id FROM channel_tasks WHERE owner_id=$1 AND root_task_id=$2 AND id = ANY($3::uuid[])`,
          [ownerId, parent.root_task_id, input.dependencies],
        );
        if (depRows.length !== input.dependencies.length)
          fail('All dependencies must belong to the same channel task tree.', 400);
      }
      await client.query(
        `UPDATE channel_tasks SET status='waiting' WHERE owner_id=$1 AND id=$2 AND status='running'`,
        [ownerId, parent.id],
      );
      const id = randomUUID();
      const { rows } = await client.query<TaskRow>(
        `INSERT INTO channel_tasks(
          id,owner_id,channel_id,root_task_id,parent_task_id,owner_agent_id,assignee_agent_id,
          kind,depth,task,expected_result,resources,dependencies,status
         ) VALUES($1,$2,$3,$4,$5,$6,$7,'assign',$8,$9,$10,$11::text[],$12::uuid[],'queued')
         RETURNING ${taskColumns}`,
        [
          id,
          ownerId,
          parent.channel_id,
          parent.root_task_id,
          parent.id,
          input.ownerAgentId,
          input.recipientAgentId,
          parent.depth + 1,
          input.task,
          input.expectedResult,
          input.resources,
          input.dependencies,
        ],
      );
      await scheduleReady(parent.channel_id, client);
      const { rows: refreshed } = await client.query<TaskRow>(
        `SELECT ${taskColumns} FROM channel_tasks WHERE owner_id=$1 AND id=$2`,
        [ownerId, id],
      );
      changed(client, rows[0]!);
      return toTask(refreshed[0] ?? rows[0]!);
    }, database);
  }

  async function transfer(raw: unknown, database?: PoolClient): Promise<ChannelTask> {
    const input = transferSchema.parse(raw);
    return commit(async (client) => {
      const current = await lockTask(client, input.taskId);
      if (current.assignee_agent_id !== input.fromAgentId)
        fail('Only the assigned agent can transfer this task.', 403);
      assertActive(current);
      const { rows: transfers } = await client.query<{ count: number }>(
        `SELECT count(*)::int AS count FROM channel_tasks
         WHERE owner_id=$1 AND root_task_id=$2 AND kind='transfer'`,
        [ownerId, current.root_task_id],
      );
      if (transfers[0]!.count >= maxChannelTransfers)
        fail(`This request has already been transferred ${maxChannelTransfers} times.`, 409);
      if (input.recipientAgentId === input.fromAgentId)
        fail('Transfer target must be another channel member.', 400);
      await assertMember(client, current.channel_id, input.recipientAgentId);
      await client.query(
        `UPDATE channel_tasks SET status='done', result_text='Transferred to teammate.', finished_at=now()
         WHERE owner_id=$1 AND id=$2`,
        [ownerId, current.id],
      );
      const id = randomUUID();
      const { rows } = await client.query<TaskRow>(
        `INSERT INTO channel_tasks(
          id,owner_id,channel_id,root_task_id,parent_task_id,owner_agent_id,assignee_agent_id,
          kind,depth,task,expected_result,resources,status
         ) VALUES($1,$2,$3,$4,$5,$6,$7,'transfer',$8,$9,$10,$11::text[],'queued')
         RETURNING ${taskColumns}`,
        [
          id,
          ownerId,
          current.channel_id,
          current.root_task_id,
          current.parent_task_id,
          current.owner_agent_id,
          input.recipientAgentId,
          current.depth,
          input.task,
          input.expectedResult,
          input.resources,
        ],
      );
      await scheduleReady(current.channel_id, client);
      const { rows: refreshed } = await client.query<TaskRow>(
        `SELECT ${taskColumns} FROM channel_tasks WHERE owner_id=$1 AND id=$2`,
        [ownerId, id],
      );
      changed(client, rows[0]!);
      return toTask(refreshed[0] ?? rows[0]!);
    }, database);
  }

  async function reply(raw: unknown, database?: PoolClient): Promise<ChannelTask> {
    const input = replySchema.parse(raw);
    return commit(async (client) => {
      const current = await lockTask(client, input.taskId);
      assertParticipant(current, input.senderAgentId);
      assertActive(current);
      if (input.targetAgentId === input.senderAgentId)
        fail('Cannot reply to yourself in a channel.', 400);
      await assertMember(client, current.channel_id, input.targetAgentId);
      const { rows: rootRows } = await client.query<{ reply_count: number }>(
        `SELECT reply_count FROM channel_tasks WHERE owner_id=$1 AND id=$2 FOR UPDATE`,
        [ownerId, current.root_task_id],
      );
      const count = rootRows[0]?.reply_count ?? 0;
      if (count >= maxChannelReplies)
        fail(`Channel teammate reply limit (${maxChannelReplies}) reached for this request.`, 400);
      await client.query(
        `UPDATE channel_tasks SET reply_count=reply_count+1 WHERE owner_id=$1 AND id=$2`,
        [ownerId, current.root_task_id],
      );
      const threadId = await channels.ensureChannelThread(current.channel_id, client);
      await client.query(
        `INSERT INTO messages(id,owner_id,role,text,thread_id,sender_kind,sender_agent_id,channel_task_id)
         VALUES($1,$2,'assistant',$3,$4,'agent',$5,$6)`,
        [randomUUID(), ownerId, input.text, threadId, input.senderAgentId, current.id],
      );
      const id = randomUUID();
      const { rows } = await client.query<TaskRow>(
        `INSERT INTO channel_tasks(
          id,owner_id,channel_id,root_task_id,parent_task_id,owner_agent_id,assignee_agent_id,
          kind,depth,task,expected_result,status
         ) VALUES($1,$2,$3,$4,$5,$6,$7,'reply',$8,$9,'Answer the teammate briefly in the channel.','queued')
         RETURNING ${taskColumns}`,
        [
          id,
          ownerId,
          current.channel_id,
          current.root_task_id,
          current.id,
          input.senderAgentId,
          input.targetAgentId,
          Math.min(current.depth + 1, maxChannelTaskDepth),
          input.text,
        ],
      );
      await scheduleReady(current.channel_id, client);
      const { rows: refreshed } = await client.query<TaskRow>(
        `SELECT ${taskColumns} FROM channel_tasks WHERE owner_id=$1 AND id=$2`,
        [ownerId, id],
      );
      changed(client, rows[0]!);
      return toTask(refreshed[0] ?? rows[0]!);
    }, database);
  }

  async function publishResult(
    raw: unknown,
    outcome: { status: 'done' | 'failed'; record: boolean } = { status: 'done', record: true },
    database?: PoolClient,
  ): Promise<ChannelTask> {
    const input = resultSchema.parse(raw);
    return commit(async (client) => {
      await lockTask(client, input.taskId);
      const { rows } = await client.query<TaskRow>(
        `UPDATE channel_tasks SET status=$5, result_text=$4, finished_at=now()
         WHERE owner_id=$1 AND id=$2 AND assignee_agent_id=$3 AND status IN ('running','waiting','queued')
         RETURNING ${taskColumns}`,
        [ownerId, input.taskId, input.agentId, input.text, outcome.status],
      );
      const task = rows[0];
      if (!task) fail('Active channel task not found for this agent.', 404);
      const threadId = await channels.ensureChannelThread(task.channel_id, client);
      if (outcome.record)
        await client.query(
          `INSERT INTO messages(id,owner_id,role,text,thread_id,sender_kind,sender_agent_id,channel_task_id)
           VALUES($1,$2,'assistant',$3,$4,'agent',$5,$6)`,
          [randomUUID(), ownerId, input.text, threadId, input.agentId, task.id],
        );
      await resumeParent(
        client,
        task,
        `${outcome.status === 'done' ? 'finished with result' : 'failed'}:\n${input.text}`,
      );
      await scheduleReady(task.channel_id, client);
      changed(client, task);
      return toTask(task);
    }, database);
  }

  async function cancelTask(taskId: string, by: 'owner' | 'turn' = 'owner') {
    await commit(async (client) => {
      const task = await lockTask(client, taskId);
      if (!isActive(task) || (by === 'turn' && task.status === 'waiting')) return;
      await client.query(
        `UPDATE channel_tasks SET status='cancelled', finished_at=now() WHERE owner_id=$1 AND id=$2`,
        [ownerId, task.id],
      );
      await resumeParent(client, task, 'was cancelled.');
      await scheduleReady(task.channel_id, client);
      changed(client, task);
    });
  }

  async function cancelChannel(channelId: string) {
    const { rows } = await pool.query<{ root_task_id: string }>(
      `SELECT DISTINCT root_task_id FROM channel_tasks
       WHERE owner_id=$1 AND channel_id=$2 AND status IN ('queued','blocked','running','waiting')`,
      [ownerId, z.uuid().parse(channelId)],
    );
    for (const { root_task_id } of rows) await cancelTree(root_task_id);
  }

  async function finishFromTurn(turnId: string, succeeded: boolean) {
    const task = (
      await pool.query<{ id: string; assignee_agent_id: string; error: string | null }>(
        `${requestTurnsSql}
         SELECT t.id,t.assignee_agent_id,u.error FROM channel_tasks t
         JOIN turns u ON u.id=$2 AND u.owner_id=t.owner_id
         WHERE t.owner_id=$1 AND t.turn_id IN (SELECT id FROM line) AND t.status='running'`,
        [ownerId, turnId],
      )
    ).rows[0];
    if (!task) return;
    const reply = (
      await pool.query<{ text: string; failure: boolean }>(
        `SELECT text,COALESCE(stream_id LIKE '%failure:'||$2::text,false) AS failure FROM messages
         WHERE owner_id=$1 AND turn_id=$2::uuid AND role='assistant' AND text<>''
         ORDER BY created_at DESC,id DESC LIMIT 1`,
        [ownerId, turnId],
      )
    ).rows[0];
    await publishResult(
      {
        taskId: task.id,
        agentId: task.assignee_agent_id,
        text: succeeded
          ? (reply?.text ?? 'Finished without a written result.')
          : `This step failed: ${task.error ?? 'the work stopped before it finished.'}`.slice(
              0,
              32_000,
            ),
      },
      { status: succeeded ? 'done' : 'failed', record: succeeded ? !reply : !reply?.failure },
    );
  }

  async function cancelTree(
    taskId: string,
    database?: PoolClient,
    agentId?: string,
  ): Promise<{
    rootTaskId: string;
    channelId: string;
    cancelledIds: string[];
  }> {
    const validId = z.uuid().parse(taskId);
    const cancel = async (client: PoolClient) => {
      const target = await lockTask(client, validId);
      if (agentId) assertParticipant(target, agentId);
      const { root_task_id: rootTaskId, channel_id: channelId } = target;
      const { rows: cancelled } = await client.query<{ id: string }>(
        `UPDATE channel_tasks SET status='cancelled', finished_at=now()
         WHERE owner_id=$1 AND root_task_id=$2 AND status IN ('queued','blocked','running','waiting')
         RETURNING id`,
        [ownerId, rootTaskId],
      );
      const cancelledIds = cancelled.map((row) => row.id);
      let turnIds: string[] = [];
      if (cancelledIds.length) {
        turnIds = await stopTurns(client, ownerId, 'channel_task_id', cancelledIds);
        await client.query(
          `UPDATE mailbox_deliveries SET status='cancelled', updated_at=now()
           WHERE owner_id=$1 AND channel_task_id = ANY($2::uuid[]) AND status IN ('queued','running')`,
          [ownerId, cancelledIds],
        );
      }
      await scheduleReady(channelId, client);
      afterCommit(client, () => {
        if (turnIds.length) void options.onAbortTurns?.(turnIds).catch(() => {});
        options.onTaskChanged?.(channelId, rootTaskId);
      });
      return { rootTaskId, channelId, cancelledIds };
    };
    return commit(cancel, database);
  }

  async function reassign(channelId: string, taskId: string, raw: unknown): Promise<ChannelTask> {
    const { agentId } = z.object({ agentId: z.uuid() }).strict().parse(raw);
    const channel = await channels.get(channelId);
    if (!channel || channel.archivedAt) fail('Channel not found.', 404);
    if (!channel.memberAgentIds.includes(agentId))
      fail('Choose an agent that is a member of this channel.', 400);
    return commit(async (client) => {
      await lockChannel(client, channel.id);
      const { rows } = await client.query<TaskRow>(
        `UPDATE channel_tasks SET dismissed_at=now()
         WHERE owner_id=$1 AND id=$2 AND channel_id=$3 AND status IN ('failed','cancelled')
           AND dismissed_at IS NULL
         RETURNING ${taskColumns}`,
        [ownerId, z.uuid().parse(taskId), channel.id],
      );
      const stopped = rows[0];
      if (!stopped) fail('Only a stopped task that is still shown can be reassigned.', 409);
      const id = randomUUID();
      const inserted = await client.query<TaskRow>(
        `INSERT INTO channel_tasks(
          id,owner_id,channel_id,root_task_id,owner_agent_id,assignee_agent_id,
          kind,depth,task,expected_result,resources,status
         ) VALUES($1,$2,$3,$1,$4,$4,'root',0,$5,$6,$7::text[],'queued')
         RETURNING ${taskColumns}`,
        [
          id,
          ownerId,
          channel.id,
          agentId,
          stopped.task,
          stopped.expected_result || 'Complete the requested work and report the result.',
          stopped.resources ?? [],
        ],
      );
      await scheduleReady(channel.id, client);
      changed(client, inserted.rows[0]!);
      return toTask(inserted.rows[0]!);
    });
  }

  async function dismiss(channelId: string, taskId: string): Promise<ChannelTask> {
    const { rows } = await pool.query<TaskRow>(
      `UPDATE channel_tasks SET dismissed_at=now()
       WHERE owner_id=$1 AND id=$2 AND channel_id=$3 AND status IN ('failed','cancelled')
         AND dismissed_at IS NULL
       RETURNING ${taskColumns}`,
      [ownerId, z.uuid().parse(taskId), z.uuid().parse(channelId)],
    );
    if (!rows[0]) fail('Stopped task not found.', 404);
    const task = toTask(rows[0]);
    options.onTaskChanged?.(task.channelId, task.id);
    return task;
  }

  async function listTasks(channelId: string): Promise<ChannelTask[]> {
    const validId = z.uuid().parse(channelId);
    const { rows } = await pool.query<TaskRow>(
      `SELECT ${taskColumns} FROM channel_tasks WHERE owner_id=$1 AND channel_id=$2 ORDER BY created_at DESC LIMIT 100`,
      [ownerId, validId],
    );
    return rows.map(toTask);
  }

  function registerRoutes(app: FastifyInstance) {
    app.get<{ Params: { id: string } }>('/api/agent-channels/:id/tasks', async (request) => {
      return { tasks: await listTasks(request.params.id) };
    });

    app.post<{ Params: { id: string } }>(
      '/api/agent-channels/:id/messages',
      async (request, reply) => {
        const body = z
          .object({
            text: z.string().trim().min(1).max(32_000),
            clientMessageId: z.uuid().optional(),
          })
          .strict()
          .parse(request.body);
        refuseCodeForAgents(body.text);
        const result = await postOwnerMessage(request.params.id, body.text, body.clientMessageId);
        return reply.code(201).send(result);
      },
    );

    app.post<{ Params: { id: string; taskId: string } }>(
      '/api/agent-channels/:id/tasks/:taskId/cancel',
      async (request) => {
        return cancelTree(request.params.taskId);
      },
    );

    app.post<{ Params: { id: string; taskId: string } }>(
      '/api/agent-channels/:id/tasks/:taskId/reassign',
      async (request) => ({
        task: await reassign(request.params.id, request.params.taskId, request.body),
      }),
    );

    app.post<{ Params: { id: string; taskId: string } }>(
      '/api/agent-channels/:id/tasks/:taskId/dismiss',
      async (request) => ({ task: await dismiss(request.params.id, request.params.taskId) }),
    );
  }

  return {
    postOwnerMessage,
    assign,
    transfer,
    reply,
    publishResult,
    finishFromTurn,
    cancelTree,
    cancelTask,
    cancelChannel,
    reassign,
    dismiss,
    scheduleReady,
    listTasks,
    registerRoutes,
  };
}

export type ChannelTasksService = ReturnType<typeof createChannelTasksService>;
