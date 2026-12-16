import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import { extractMentionedAgentIds, type AgentChannelsService } from './agent-channels.ts';
import type { AgentsService } from './agents.ts';

const createBindingSchema = z
  .object({
    platform: z.enum(['telegram', 'whatsapp']),
    externalAccountId: z.string().trim().min(1).max(120).default('default'),
    externalChatId: z.string().trim().min(1).max(200),
    targetKind: z.enum(['agent', 'channel']),
    targetId: z.uuid(),
  })
  .strict();

export interface ExternalChannelBinding {
  id: string;
  platform: 'telegram' | 'whatsapp';
  externalAccountId: string;
  externalChatId: string;
  targetKind: 'agent' | 'channel';
  targetId: string;
  createdAt: string;
}

export interface ResolvedInboundRoute {
  targetKind: 'agent' | 'channel';
  targetId: string;
  via: 'mention' | 'exact_binding' | 'account_default' | 'fallback_default';
}

interface BindingRow {
  id: string;
  platform: string;
  external_account_id: string;
  external_chat_id: string;
  target_kind: string;
  target_id: string;
  created_at: Date;
}

const columns = `id,platform,external_account_id,external_chat_id,target_kind,target_id,created_at`;

function toBinding(row: BindingRow): ExternalChannelBinding {
  return {
    id: row.id,
    platform: row.platform as 'telegram' | 'whatsapp',
    externalAccountId: row.external_account_id,
    externalChatId: row.external_chat_id,
    targetKind: row.target_kind as 'agent' | 'channel',
    targetId: row.target_id,
    createdAt: row.created_at.toISOString(),
  };
}

function fail(message: string, statusCode = 400): never {
  throw Object.assign(new Error(message), { statusCode });
}

export function createChannelBindingsService(options: {
  pool: Pool;
  ownerId: string;
  agents: AgentsService;
  channels: AgentChannelsService;
}) {
  const { pool, ownerId, agents, channels } = options;

  async function list(): Promise<ExternalChannelBinding[]> {
    const { rows } = await pool.query<BindingRow>(
      `SELECT ${columns} FROM external_channel_bindings WHERE owner_id=$1 ORDER BY created_at ASC`,
      [ownerId],
    );
    return rows.map(toBinding);
  }

  async function upsert(raw: unknown): Promise<ExternalChannelBinding> {
    const input = createBindingSchema.parse(raw);
    if (input.targetKind === 'agent') {
      const agent = await agents.get(input.targetId);
      if (!agent || agent.archivedAt) fail('Target agent not found.', 404);
    } else {
      const channel = await channels.get(input.targetId);
      if (!channel || channel.archivedAt) fail('Target channel not found.', 404);
    }
    const id = randomUUID();
    const { rows } = await pool.query<BindingRow>(
      `INSERT INTO external_channel_bindings(
        id,owner_id,platform,external_account_id,external_chat_id,target_kind,target_id
       ) VALUES($1,$2,$3,$4,$5,$6,$7)
       ON CONFLICT (owner_id, platform, external_account_id, external_chat_id)
       DO UPDATE SET target_kind=EXCLUDED.target_kind, target_id=EXCLUDED.target_id
       RETURNING ${columns}`,
      [
        id,
        ownerId,
        input.platform,
        input.externalAccountId,
        input.externalChatId,
        input.targetKind,
        input.targetId,
      ],
    );
    return toBinding(rows[0]!);
  }

  async function remove(id: string): Promise<void> {
    const validId = z.uuid().parse(id);
    const result = await pool.query(
      'DELETE FROM external_channel_bindings WHERE owner_id=$1 AND id=$2',
      [ownerId, validId],
    );
    if (!result.rowCount) fail('Channel binding not found.', 404);
  }

  async function resolveInboundRoute(input: {
    platform: 'telegram' | 'whatsapp';
    externalAccountId?: string;
    externalChatId: string;
    text: string;
  }): Promise<ResolvedInboundRoute> {
    const allAgents = await agents.list();
    const trimmed = input.text.trim();
    if (trimmed.startsWith('@')) {
      const leading = trimmed.split(/\s+/)[0] ?? '';
      const mentioned = extractMentionedAgentIds(leading, allAgents);
      if (mentioned.length === 1) {
        return { targetKind: 'agent', targetId: mentioned[0]!, via: 'mention' };
      }
    }

    const accountId = input.externalAccountId?.trim() || 'default';
    const { rows } = await pool.query<BindingRow>(
      `SELECT ${columns} FROM external_channel_bindings
       WHERE owner_id=$1 AND platform=$2 AND external_account_id=$3
         AND external_chat_id IN ($4, '*')
       ORDER BY CASE WHEN external_chat_id=$4 THEN 0 ELSE 1 END LIMIT 1`,
      [ownerId, input.platform, accountId, input.externalChatId],
    );
    if (rows[0]) {
      return {
        targetKind: rows[0].target_kind as 'agent' | 'channel',
        targetId: rows[0].target_id,
        via:
          rows[0].external_chat_id === input.externalChatId ? 'exact_binding' : 'account_default',
      };
    }

    const fallback =
      allAgents.find((agent) => agent.isDefault) ?? (await agents.ensureDefaultAgent());
    return { targetKind: 'agent', targetId: fallback.id, via: 'fallback_default' };
  }

  function registerRoutes(app: FastifyInstance) {
    app.get('/api/channel-bindings', async () => ({ bindings: await list() }));

    app.post('/api/channel-bindings', async (request, reply) => {
      const binding = await upsert(request.body);
      return reply.code(201).send({ binding });
    });

    app.delete<{ Params: { id: string } }>('/api/channel-bindings/:id', async (request, reply) => {
      await remove(request.params.id);
      return reply.code(204).send();
    });

    app.post('/api/channel-bindings/resolve', async (request) => {
      const body = z
        .object({
          platform: z.enum(['telegram', 'whatsapp']),
          externalAccountId: z.string().trim().min(1).max(120).optional(),
          externalChatId: z.string().trim().min(1).max(200),
          text: z.string().max(32_000).default(''),
        })
        .strict()
        .parse(request.body);
      return resolveInboundRoute(body);
    });
  }

  return {
    list,
    upsert,
    remove,
    resolveInboundRoute,
    registerRoutes,
  };
}

export type ChannelBindingsService = ReturnType<typeof createChannelBindingsService>;
