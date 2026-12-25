import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { Pool, PoolClient } from 'pg';
import { z } from 'zod';
import { codeForAgents } from '../shared/verification-code.ts';
import {
  maxAgentHops,
  senderKinds,
  type AgentHandoff,
  type MailboxDelivery,
  type SenderKind,
} from '../shared/multi-agent.ts';
import type { Artifact } from '../shared/contracts.ts';
import type { AgentsService } from './agents.ts';
import { afterCommit, transaction } from './transaction.ts';
import { requestTurnsSql, waitingTurnSql } from './turn-chain.ts';

const artifactSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  mimeType: z.string(),
  size: z.number(),
  url: z.string(),
});

const enqueueSchema = z
  .object({
    id: z.uuid().optional(),
    text: z.string().trim().max(32_000),
    attachments: z.array(artifactSchema).max(20).default([]),
    senderKind: z.enum(senderKinds).default('owner'),
    senderAgentId: z.uuid().nullable().optional(),
    channelTaskId: z.uuid().nullable().optional(),
    threadId: z.uuid().optional(),
    hops: z.number().int().min(0).max(maxAgentHops).default(0),
    replyToDeliveryId: z.uuid().nullable().optional(),
  })
  .strict()
  .refine((input) => input.text || input.attachments.length, 'Write a message or attach a file.');

const ownerMessageSchema = z
  .object({
    text: z.string().trim().max(32_000).default(''),
    attachmentIds: z.array(z.uuid()).max(20).default([]),
    clientMessageId: z.uuid().optional(),
  })
  .strict()
  .refine((input) => input.text || input.attachmentIds.length, 'Write a message or attach a file.');

export async function stopTurns(
  client: PoolClient,
  ownerId: string,
  column: 'id' | 'channel_task_id',
  ids: string[],
): Promise<string[]> {
  const { rows } = await client.query<{ id: string }>(
    `UPDATE turns SET status='cancelled',finished_at=now(),withdrawn=true
     WHERE owner_id=$1 AND ${column}=ANY($2::uuid[]) AND status IN ('queued','running','waiting')
     RETURNING id`,
    [ownerId, ids],
  );
  return rows.map((row) => row.id);
}

export function refuseCodeForAgents(text: string) {
  if (codeForAgents(text))
    throw Object.assign(
      new Error(
        'This message looks like a verification or security code, and agents never receive codes. Enter it where Mates asked for it.',
      ),
      { statusCode: 400, code: 'code_for_agent' },
    );
}

const editDeliverySchema = z
  .object({
    text: z.string().trim().min(1).max(32_000),
  })
  .strict();

const reorderSchema = z
  .object({
    deliveryIds: z.array(z.uuid()).min(1).max(200),
  })
  .strict();

interface MailboxRow {
  id: string;
  recipient_agent_id: string;
  thread_id: string;
  sender_kind: string;
  sender_agent_id: string | null;
  channel_task_id: string | null;
  text: string;
  attachments: unknown;
  position: number;
  status: string;
  turn_id: string | null;
  created_at: Date;
  updated_at: Date;
}

const columns = `id,recipient_agent_id,thread_id,sender_kind,sender_agent_id,channel_task_id,text,attachments,position,status,turn_id,created_at,updated_at`;

function toDelivery(row: MailboxRow): MailboxDelivery {
  return {
    id: row.id,
    recipientAgentId: row.recipient_agent_id,
    threadId: row.thread_id,
    senderKind: row.sender_kind as SenderKind,
    senderAgentId: row.sender_agent_id,
    channelTaskId: row.channel_task_id,
    text: row.text,
    attachments: Array.isArray(row.attachments) ? row.attachments : [],
    position: row.position,
    status: row.status as MailboxDelivery['status'],
    turnId: row.turn_id,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

function fail(message: string, statusCode = 400): never {
  throw Object.assign(new Error(message), { statusCode });
}

export function createMailboxService(options: {
  pool: Pool;
  ownerId: string;
  agents: AgentsService;
  onQueueChanged?: (agentId: string) => void;
  onDrainRequested?: (agentId: string) => void;
  onCancelTurn?: (turnId: string) => Promise<void>;
  onChannelTaskDropped?: (taskId: string, by: 'owner' | 'turn') => Promise<void>;
  attachments?: (client: PoolClient, ids: string[]) => Promise<Artifact[]>;
}) {
  const { pool, ownerId, agents } = options;

  async function enqueue(
    recipientAgentId: string,
    raw: unknown,
    client?: PoolClient,
  ): Promise<MailboxDelivery> {
    const agentId = z.uuid().parse(recipientAgentId);
    const input = enqueueSchema.parse(raw);
    const run = async (db: PoolClient) => {
      const threadId = input.threadId ?? (await agents.ensureDmThread(agentId, db));
      const { rows: maxRows } = await db.query<{ next_pos: number }>(
        `SELECT COALESCE(MAX(position), -1) + 1 AS next_pos FROM mailbox_deliveries
         WHERE owner_id=$1 AND recipient_agent_id=$2 AND status='queued'`,
        [ownerId, agentId],
      );
      const id = input.id ?? randomUUID();
      const { rows } = await db.query<MailboxRow>(
        `INSERT INTO mailbox_deliveries(
          id,owner_id,recipient_agent_id,thread_id,sender_kind,sender_agent_id,
          channel_task_id,text,attachments,position,status,hops,reply_to_delivery_id
         ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10,'queued',$11,$12)
         ON CONFLICT (id) DO NOTHING
         RETURNING ${columns}`,
        [
          id,
          ownerId,
          agentId,
          threadId,
          input.senderKind,
          input.senderAgentId ?? null,
          input.channelTaskId ?? null,
          input.text,
          JSON.stringify(input.attachments),
          maxRows[0]?.next_pos ?? 0,
          input.hops,
          input.replyToDeliveryId ?? null,
        ],
      );
      if (rows[0]) return toDelivery(rows[0]);
      const { rows: previous } = await db.query<MailboxRow>(
        `SELECT ${columns} FROM mailbox_deliveries
         WHERE id=$1 AND owner_id=$2 AND recipient_agent_id=$3 AND thread_id=$4 AND sender_kind=$5
           AND text=$6 AND attachments=$7::jsonb`,
        [
          id,
          ownerId,
          agentId,
          threadId,
          input.senderKind,
          input.text,
          JSON.stringify(input.attachments),
        ],
      );
      if (!previous[0]) fail('This message ID is already in use. Send this as a new message.', 409);
      if (previous[0].status === 'cancelled')
        fail('This message was cancelled before it finished. Send it again as a new message.', 409);
      return toDelivery(previous[0]);
    };
    const delivery = client ? await run(client) : await transaction(run, pool);
    const notify = () => {
      options.onQueueChanged?.(agentId);
      options.onDrainRequested?.(agentId);
    };
    if (client) afterCommit(client, notify);
    else notify();
    return delivery;
  }

  async function listQueue(agentId: string): Promise<MailboxDelivery[]> {
    const validId = z.uuid().parse(agentId);
    const { rows } = await pool.query<MailboxRow>(
      `SELECT ${columns} FROM mailbox_deliveries
       WHERE owner_id=$1 AND recipient_agent_id=$2 AND status IN ('queued','running')
       ORDER BY CASE WHEN status='running' THEN 0 ELSE 1 END, position ASC, created_at ASC`,
      [ownerId, validId],
    );
    return rows.map(toDelivery);
  }

  async function edit(agentId: string, deliveryId: string, raw: unknown): Promise<MailboxDelivery> {
    const validAgent = z.uuid().parse(agentId);
    const validDelivery = z.uuid().parse(deliveryId);
    const input = editDeliverySchema.parse(raw);
    const updated = await transaction(async (client) => {
      const { rows } = await client.query<MailboxRow>(
        `UPDATE mailbox_deliveries SET text=$4, updated_at=now()
         WHERE owner_id=$1 AND recipient_agent_id=$2 AND id=$3 AND status='queued'
         RETURNING ${columns}`,
        [ownerId, validAgent, validDelivery, input.text],
      );
      if (!rows[0]) fail('Queued message not found or already running.', 409);
      return toDelivery(rows[0]);
    }, pool);
    options.onQueueChanged?.(validAgent);
    return updated;
  }

  async function reorder(agentId: string, raw: unknown): Promise<MailboxDelivery[]> {
    const validAgent = z.uuid().parse(agentId);
    const { deliveryIds } = reorderSchema.parse(raw);
    await transaction(async (client) => {
      const { rows } = await client.query<{ id: string }>(
        `SELECT id FROM mailbox_deliveries
         WHERE owner_id=$1 AND recipient_agent_id=$2 AND status='queued'
         ORDER BY position ASC, created_at ASC FOR UPDATE`,
        [ownerId, validAgent],
      );
      const existingIds = rows.map((row) => row.id);
      const orderMap = new Map(deliveryIds.map((id, index) => [id, index]));
      const sorted = [...existingIds].sort((a, b) => {
        const ai = orderMap.get(a);
        const bi = orderMap.get(b);
        if (ai !== undefined && bi !== undefined) return ai - bi;
        if (ai !== undefined) return -1;
        if (bi !== undefined) return 1;
        return 0;
      });
      for (let index = 0; index < sorted.length; index++) {
        await client.query(
          `UPDATE mailbox_deliveries SET position=$4, updated_at=now()
           WHERE owner_id=$1 AND recipient_agent_id=$2 AND id=$3`,
          [ownerId, validAgent, sorted[index], index],
        );
      }
    }, pool);
    options.onQueueChanged?.(validAgent);
    return listQueue(validAgent);
  }

  async function cancel(agentId: string, deliveryId: string): Promise<MailboxDelivery> {
    const validAgent = z.uuid().parse(agentId);
    const validDelivery = z.uuid().parse(deliveryId);
    const cancelled = await transaction(async (client) => {
      const { rows } = await client.query<MailboxRow>(
        `UPDATE mailbox_deliveries SET status='cancelled', updated_at=now()
         WHERE owner_id=$1 AND recipient_agent_id=$2 AND id=$3 AND status IN ('queued','running')
         RETURNING ${columns}`,
        [ownerId, validAgent, validDelivery],
      );
      if (!rows[0]) fail('Delivery not found or already finished.', 404);
      if (rows[0].turn_id) await stopTurns(client, ownerId, 'id', [rows[0].turn_id]);
      return toDelivery(rows[0]);
    }, pool);
    if (cancelled.turnId && options.onCancelTurn) await options.onCancelTurn(cancelled.turnId);
    if (cancelled.channelTaskId)
      await options.onChannelTaskDropped?.(cancelled.channelTaskId, 'owner');
    options.onQueueChanged?.(validAgent);
    options.onDrainRequested?.(validAgent);
    return cancelled;
  }

  async function sendNow(agentId: string, deliveryId: string): Promise<MailboxDelivery[]> {
    const validAgent = z.uuid().parse(agentId);
    const validDelivery = z.uuid().parse(deliveryId);
    const queue = await listQueue(validAgent);
    const waiting = queue.filter((item) => item.status === 'queued');
    if (!waiting.some((item) => item.id === validDelivery))
      fail('Queued message not found or already running.', 409);
    await reorder(validAgent, {
      deliveryIds: [
        validDelivery,
        ...waiting.flatMap((item) => (item.id === validDelivery ? [] : [item.id])),
      ],
    });
    const running = queue.find((item) => item.status === 'running');
    if (running)
      await cancel(validAgent, running.id).catch((error: { statusCode?: number }) => {
        if (error.statusCode !== 404) throw error;
      });
    else options.onDrainRequested?.(validAgent);
    return listQueue(validAgent);
  }

  async function claimNext(agentId: string): Promise<MailboxDelivery | null> {
    const validAgent = z.uuid().parse(agentId);
    const claimed = await transaction(async (client) => {
      const active = await client.query<{ id: string }>(
        `SELECT id FROM mailbox_deliveries
         WHERE owner_id=$1 AND recipient_agent_id=$2 AND status='running'
         LIMIT 1 FOR UPDATE`,
        [ownerId, validAgent],
      );
      if (active.rows[0]) return null;
      const next = await client.query<MailboxRow>(
        `SELECT ${columns} FROM mailbox_deliveries d
         WHERE owner_id=$1 AND recipient_agent_id=$2 AND status='queued'
           AND (sender_kind='owner' OR channel_task_id IS NOT NULL OR NOT EXISTS (
             SELECT 1 FROM turns w WHERE w.owner_id=d.owner_id AND w.session_id=d.thread_id AND ${waitingTurnSql('w')}))
         ORDER BY position ASC, created_at ASC LIMIT 1 FOR UPDATE SKIP LOCKED`,
        [ownerId, validAgent],
      );
      if (!next.rows[0]) return null;
      const { rows } = await client.query<MailboxRow>(
        `UPDATE mailbox_deliveries SET status='running', turn_id=NULL, updated_at=now()
         WHERE owner_id=$1 AND recipient_agent_id=$2 AND id=$3
         RETURNING ${columns}`,
        [ownerId, validAgent, next.rows[0].id],
      );
      return toDelivery(rows[0]!);
    }, pool);
    if (claimed) options.onQueueChanged?.(validAgent);
    return claimed;
  }

  async function release(deliveryId: string): Promise<void> {
    const { rows } = await pool.query<{ recipient_agent_id: string }>(
      `UPDATE mailbox_deliveries SET status='queued', updated_at=now()
       WHERE owner_id=$1 AND id=$2 AND status='running' AND turn_id IS NULL
       RETURNING recipient_agent_id`,
      [ownerId, z.uuid().parse(deliveryId)],
    );
    if (rows[0]) options.onQueueChanged?.(rows[0].recipient_agent_id);
  }

  async function complete(
    deliveryId: string,
    status: 'done' | 'cancelled' = 'done',
  ): Promise<MailboxDelivery | null> {
    const validId = z.uuid().parse(deliveryId);
    const { rows } = await pool.query<MailboxRow>(
      `UPDATE mailbox_deliveries SET status=$3, updated_at=now()
       WHERE owner_id=$1 AND id=$2 AND status IN ('queued','running')
       RETURNING ${columns}`,
      [ownerId, validId, status],
    );
    const finished = rows[0] ? toDelivery(rows[0]) : null;
    if (finished) {
      if (status === 'cancelled' && finished.channelTaskId)
        await options.onChannelTaskDropped?.(finished.channelTaskId, 'turn');
      options.onQueueChanged?.(finished.recipientAgentId);
      options.onDrainRequested?.(finished.recipientAgentId);
    }
    return finished;
  }

  async function sendAgentMessage(input: {
    senderAgentId: string;
    recipientAgentId: string;
    task: string;
    expectedResult?: string;
    turnId?: string;
  }) {
    if (input.senderAgentId === input.recipientAgentId)
      fail('An agent cannot send a delegation message to itself.', 400);
    const recipient = await agents.get(input.recipientAgentId);
    if (!recipient || recipient.archivedAt) fail('Recipient agent not found.', 404);
    const current = input.turnId
      ? (
          await pool.query<{ hops: number }>(
            `${requestTurnsSql}
             SELECT hops FROM mailbox_deliveries WHERE owner_id=$1 AND turn_id IN (SELECT id FROM line)
             ORDER BY hops DESC LIMIT 1`,
            [ownerId, z.uuid().parse(input.turnId)],
          )
        ).rows[0]?.hops
      : undefined;
    const hops = (current ?? 0) + 1;
    if (hops > maxAgentHops)
      fail(
        `Agents have already passed this request on ${maxAgentHops} times. Tell the owner what you have so far instead of messaging another agent.`,
        409,
      );
    const body = input.expectedResult
      ? `${input.task}\n\nExpected result: ${input.expectedResult}`
      : input.task;
    const delivery = await enqueue(input.recipientAgentId, {
      text: body,
      senderKind: 'agent',
      senderAgentId: input.senderAgentId,
      hops,
    });
    await pool.query(
      `INSERT INTO messages(id,owner_id,role,text,thread_id,sender_kind,sender_agent_id)
       VALUES($1,$2,'user',$3,$4,'agent',$5)`,
      [randomUUID(), ownerId, body, delivery.threadId, input.senderAgentId],
    );
    return {
      deliveryId: delivery.id,
      recipientAgentId: recipient.id,
      recipientName: recipient.name,
      threadId: delivery.threadId,
      status: delivery.status,
    };
  }

  async function relayReply(turnId: string): Promise<MailboxDelivery | null> {
    const validTurn = z.uuid().parse(turnId);
    const reply = (
      await pool.query<{ text: string }>(
        `SELECT text FROM messages WHERE owner_id=$1 AND turn_id=$2 AND role='assistant'
           AND text<>'' AND hidden_at IS NULL
         ORDER BY created_at DESC, id DESC LIMIT 1`,
        [ownerId, validTurn],
      )
    ).rows[0]?.text;
    if (!reply) return null;
    return transaction((client) => relay(client, validTurn, reply), pool);
  }

  async function relay(client: PoolClient, validTurn: string, reply: string) {
    const messageId = randomUUID();
    const { rows } = await client.query<MailboxRow & { hops: number }>(
      `${requestTurnsSql}
       UPDATE mailbox_deliveries SET reply_message_id=$3, updated_at=now()
       WHERE owner_id=$1 AND turn_id IN (SELECT id FROM line) AND sender_kind='agent' AND sender_agent_id IS NOT NULL
         AND channel_task_id IS NULL AND reply_to_delivery_id IS NULL AND reply_message_id IS NULL
       RETURNING ${columns},hops`,
      [ownerId, validTurn, messageId],
    );
    const request = rows[0];
    if (!request?.sender_agent_id) return null;
    const sender = await agents.get(request.sender_agent_id);
    if (!sender || sender.archivedAt) return null;
    const recipient = await agents.get(request.recipient_agent_id);
    const threadId = await agents.ensureDmThread(sender.id, client);
    await client.query(
      `INSERT INTO messages(id,owner_id,role,text,thread_id,sender_kind,sender_agent_id)
       VALUES($1,$2,'user',$3,$4,'agent',$5)`,
      [messageId, ownerId, reply, threadId, request.recipient_agent_id],
    );
    const asked = request.text.length > 300 ? `${request.text.slice(0, 300)}…` : request.text;
    return enqueue(
      sender.id,
      {
        text: `${recipient?.name ?? 'Another agent'} replied to your message “${asked}”:\n\n${reply}`.slice(
          0,
          32_000,
        ),
        senderKind: 'agent',
        senderAgentId: request.recipient_agent_id,
        threadId,
        hops: request.hops,
        replyToDeliveryId: request.id,
      },
      client,
    );
  }

  async function listHandoffs(agentId: string): Promise<AgentHandoff[]> {
    const validId = z.uuid().parse(agentId);
    const agent = await agents.get(validId);
    if (!agent) fail('Agent not found.', 404);
    const { rows } = await pool.query<{
      id: string;
      recipient_agent_id: string;
      text: string;
      status: string;
      created_at: Date;
      updated_at: Date;
      reply_message_id: string | null;
      reply_text: string | null;
      reply_at: Date | null;
      needs_owner: boolean;
    }>(
      `SELECT d.id,d.recipient_agent_id,d.text,d.status,d.created_at,d.updated_at,d.reply_message_id,
         m.text AS reply_text,m.created_at AS reply_at,
         EXISTS(SELECT 1 FROM turns w WHERE w.owner_id=d.owner_id AND w.id=d.turn_id AND ${waitingTurnSql('w')}) AS needs_owner
       FROM mailbox_deliveries d
       LEFT JOIN messages m ON m.id=d.reply_message_id AND m.owner_id=d.owner_id
       WHERE d.owner_id=$1 AND d.sender_agent_id=$2 AND d.sender_kind='agent'
         AND d.reply_to_delivery_id IS NULL AND d.channel_task_id IS NULL
         AND d.created_at>COALESCE((SELECT max(archived_at) FROM threads
           WHERE owner_id=$1 AND agent_id=$2 AND archived_at IS NOT NULL),'-infinity')
       ORDER BY d.created_at DESC LIMIT 50`,
      [ownerId, validId],
    );
    return rows.reverse().map((row) => ({
      id: row.id,
      recipientAgentId: row.recipient_agent_id,
      text: row.text,
      status: row.status as AgentHandoff['status'],
      needsOwner: row.needs_owner,
      createdAt: row.created_at.toISOString(),
      updatedAt: row.updated_at.toISOString(),
      reply:
        row.reply_message_id && row.reply_text !== null && row.reply_at
          ? {
              messageId: row.reply_message_id,
              text: row.reply_text,
              at: row.reply_at.toISOString(),
            }
          : null,
    }));
  }

  function registerRoutes(app: FastifyInstance) {
    app.get<{ Params: { id: string } }>('/api/agents/:id/queue', async (request) => {
      return { queue: await listQueue(request.params.id) };
    });

    app.get<{ Params: { id: string } }>('/api/agents/:id/handoffs', async (request) => {
      return { handoffs: await listHandoffs(request.params.id) };
    });

    app.post<{ Params: { id: string } }>('/api/agents/:id/queue', async (request, reply) => {
      const { text, attachmentIds, clientMessageId } = ownerMessageSchema.parse(request.body);
      refuseCodeForAgents(text);
      const agentId = z.uuid().parse(request.params.id);
      const delivery = await transaction(async (client) => {
        if (attachmentIds.length && !options.attachments)
          fail('Files cannot be sent to an agent here.', 409);
        const attachments = attachmentIds.length
          ? await options.attachments!(client, attachmentIds)
          : [];
        return enqueue(
          agentId,
          { id: clientMessageId, text, attachments, senderKind: 'owner' },
          client,
        );
      }, pool);
      return reply.code(201).send({ delivery });
    });

    app.post<{ Params: { id: string } }>('/api/agents/:id/queue/reorder', async (request) => {
      return { queue: await reorder(request.params.id, request.body) };
    });

    app.post<{ Params: { id: string; deliveryId: string } }>(
      '/api/agents/:id/queue/:deliveryId/now',
      async (request) => ({
        queue: await sendNow(request.params.id, request.params.deliveryId),
      }),
    );

    app.patch<{ Params: { id: string; deliveryId: string } }>(
      '/api/agents/:id/queue/:deliveryId',
      async (request) => {
        const { text } = editDeliverySchema.parse(request.body);
        refuseCodeForAgents(text);
        return { delivery: await edit(request.params.id, request.params.deliveryId, { text }) };
      },
    );

    app.delete<{ Params: { id: string; deliveryId: string } }>(
      '/api/agents/:id/queue/:deliveryId',
      async (request) => {
        return { delivery: await cancel(request.params.id, request.params.deliveryId) };
      },
    );
  }

  return {
    enqueue,
    listQueue,
    edit,
    reorder,
    cancel,
    sendNow,
    claimNext,
    release,
    complete,
    sendAgentMessage,
    relayReply,
    listHandoffs,
    registerRoutes,
  };
}

export type MailboxService = ReturnType<typeof createMailboxService>;
