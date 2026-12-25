import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { Pool, PoolClient } from 'pg';
import { z } from 'zod';
import {
  channelIconSchema,
  maxChannelMembers,
  type AgentChannel,
  type AgentProfile,
} from '../shared/multi-agent.ts';
import type { AgentsService } from './agents.ts';
import { transaction } from './transaction.ts';

const createChannelSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    title: z.string().trim().max(160).default(''),
    instructions: z.string().trim().max(12_000).default(''),
    memberAgentIds: z
      .array(z.uuid())
      .min(1)
      .max(maxChannelMembers)
      .refine((ids) => new Set(ids).size === ids.length, 'Pass each agent id once.'),
    leadAgentId: z.uuid().nullable().optional(),
    isolated: z.boolean().default(false),
    icon: channelIconSchema.default({}),
  })
  .strict();

const updateChannelSchema = z
  .object({
    name: z.string().trim().min(1).max(80).optional(),
    title: z.string().trim().max(160).optional(),
    instructions: z.string().trim().max(12_000).optional(),
    addMemberAgentIds: z.array(z.uuid()).max(maxChannelMembers).optional(),
    removeMemberAgentIds: z.array(z.uuid()).max(maxChannelMembers).optional(),
    leadAgentId: z.uuid().nullable().optional(),
    isolated: z.boolean().optional(),
    icon: channelIconSchema.optional(),
    archived: z.boolean().optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0);

interface ChannelRow {
  id: string;
  name: string;
  title: string;
  instructions: string;
  lead_agent_id: string | null;
  isolated: boolean;
  icon: unknown;
  archived_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

const channelColumns = `id,name,title,instructions,lead_agent_id,isolated,icon,archived_at,created_at,updated_at`;

function fail(message: string, statusCode = 400): never {
  throw Object.assign(new Error(message), { statusCode });
}

export function extractMentionedAgentIds(text: string, members: readonly AgentProfile[]): string[] {
  const tokens = [...text.matchAll(/(?:^|[\s(])@([a-zA-Z0-9_-]{1,48})/g)].map((match) =>
    match[1]!.toLowerCase(),
  );
  if (!tokens.length) return [];
  const tokenSet = new Set(tokens);
  const matched: string[] = [];
  for (const member of members) {
    const slug = member.slug.toLowerCase();
    const firstWord = member.name.trim().toLowerCase().split(/\s+/)[0] ?? '';
    const compactName = member.name
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-');
    if (tokenSet.has(slug) || (firstWord && tokenSet.has(firstWord)) || tokenSet.has(compactName))
      matched.push(member.id);
  }
  return matched;
}

export function createAgentChannelsService(options: {
  pool: Pool;
  ownerId: string;
  agents: AgentsService;
  refresh?: () => void;
  onArchived?: (channelId: string) => Promise<void>;
}) {
  const { pool, ownerId, agents } = options;

  async function loadMembers(
    client: Pick<Pool, 'query'>,
    channelIds: string[],
  ): Promise<Map<string, string[]>> {
    const map = new Map<string, string[]>();
    if (!channelIds.length) return map;
    const { rows } = await client.query<{ channel_id: string; agent_id: string }>(
      `SELECT channel_id, agent_id FROM agent_channel_members
       WHERE channel_id = ANY($1::uuid[]) ORDER BY added_at ASC`,
      [channelIds],
    );
    for (const row of rows) {
      const list = map.get(row.channel_id) ?? [];
      list.push(row.agent_id);
      map.set(row.channel_id, list);
    }
    return map;
  }

  function toChannel(row: ChannelRow, memberAgentIds: string[]): AgentChannel {
    return {
      id: row.id,
      name: row.name,
      title: row.title,
      instructions: row.instructions,
      leadAgentId: row.lead_agent_id,
      isolated: row.isolated,
      icon: (row.icon ?? {}) as AgentChannel['icon'],
      memberAgentIds,
      archivedAt: row.archived_at ? row.archived_at.toISOString() : null,
      createdAt: row.created_at.toISOString(),
      updatedAt: row.updated_at.toISOString(),
    };
  }

  async function assertValidAgents(client: PoolClient, ids: string[]) {
    if (!ids.length) return;
    const { rows } = await client.query<{ id: string }>(
      `SELECT id FROM agents WHERE owner_id=$1 AND id = ANY($2::uuid[]) AND archived_at IS NULL`,
      [ownerId, ids],
    );
    if (rows.length !== ids.length) fail('One or more agents do not exist or are archived.', 404);
  }

  async function ensureChannelThread(channelId: string, client?: PoolClient): Promise<string> {
    const validId = z.uuid().parse(channelId);
    const run = async (db: PoolClient) => {
      const existing = await db.query<{ id: string }>(
        `SELECT id FROM threads WHERE owner_id=$1 AND agent_channel_id=$2 AND kind='channel' AND archived_at IS NULL LIMIT 1`,
        [ownerId, validId],
      );
      if (existing.rows[0]) return existing.rows[0].id;
      const id = randomUUID();
      const inserted = await db.query<{ id: string }>(
        `INSERT INTO threads(id,owner_id,kind,agent_channel_id) VALUES($1,$2,'channel',$3)
         ON CONFLICT (owner_id,agent_channel_id) WHERE archived_at IS NULL AND kind='channel' AND agent_channel_id IS NOT NULL
         DO UPDATE SET updated_at=threads.updated_at RETURNING id`,
        [id, ownerId, validId],
      );
      return inserted.rows[0]!.id;
    };
    return client ? run(client) : transaction(run, pool);
  }

  async function list(includeArchived = false): Promise<AgentChannel[]> {
    const { rows } = await pool.query<ChannelRow>(
      `SELECT ${channelColumns} FROM agent_channels WHERE owner_id=$1 ${
        includeArchived ? '' : 'AND archived_at IS NULL'
      } ORDER BY created_at ASC`,
      [ownerId],
    );
    const members = await loadMembers(
      pool,
      rows.map((row) => row.id),
    );
    return rows.map((row) => toChannel(row, members.get(row.id) ?? []));
  }

  async function get(channelId: string): Promise<AgentChannel | null> {
    const parsed = z.uuid().safeParse(channelId);
    if (!parsed.success) return null;
    const { rows } = await pool.query<ChannelRow>(
      `SELECT ${channelColumns} FROM agent_channels WHERE owner_id=$1 AND id=$2`,
      [ownerId, parsed.data],
    );
    if (!rows[0]) return null;
    const members = await loadMembers(pool, [rows[0].id]);
    return toChannel(rows[0], members.get(rows[0].id) ?? []);
  }

  async function create(raw: unknown): Promise<AgentChannel> {
    const input = createChannelSchema.parse(raw);
    const leadAgentId =
      input.leadAgentId === undefined ? input.memberAgentIds[0]! : input.leadAgentId;
    if (leadAgentId !== null && !input.memberAgentIds.includes(leadAgentId))
      fail('leadAgentId must be one of memberAgentIds.', 400);
    const created = await transaction(async (client) => {
      await assertValidAgents(client, input.memberAgentIds);
      const id = randomUUID();
      const { rows } = await client.query<ChannelRow>(
        `INSERT INTO agent_channels(id,owner_id,name,title,instructions,lead_agent_id,isolated,icon)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8::jsonb) RETURNING ${channelColumns}`,
        [
          id,
          ownerId,
          input.name,
          input.title,
          input.instructions,
          leadAgentId,
          input.isolated,
          JSON.stringify(input.icon),
        ],
      );
      for (const agentId of input.memberAgentIds) {
        await client.query(
          'INSERT INTO agent_channel_members(channel_id,agent_id) VALUES($1,$2) ON CONFLICT DO NOTHING',
          [id, agentId],
        );
      }
      await ensureChannelThread(id, client);
      return toChannel(rows[0]!, input.memberAgentIds);
    }, pool);
    options.refresh?.();
    return created;
  }

  async function update(channelId: string, raw: unknown): Promise<AgentChannel> {
    const validId = z.uuid().parse(channelId);
    const input = updateChannelSchema.parse(raw);
    const updated = await transaction(async (client) => {
      const existing = await client.query<ChannelRow>(
        `SELECT ${channelColumns} FROM agent_channels WHERE owner_id=$1 AND id=$2 FOR UPDATE`,
        [ownerId, validId],
      );
      const current = existing.rows[0];
      if (!current) fail('Channel not found.', 404);
      const memberMap = await loadMembers(client, [validId]);
      const currentMembers = new Set(memberMap.get(validId) ?? []);
      if (input.addMemberAgentIds?.length) {
        await assertValidAgents(client, input.addMemberAgentIds);
        for (const id of input.addMemberAgentIds) currentMembers.add(id);
      }
      if (input.removeMemberAgentIds?.length) {
        for (const id of input.removeMemberAgentIds) currentMembers.delete(id);
      }
      if (currentMembers.size === 0) fail('A channel must keep at least one member.', 400);
      if (currentMembers.size > maxChannelMembers)
        fail(`A channel can have at most ${maxChannelMembers} members.`, 400);
      const nextLead =
        input.leadAgentId === undefined
          ? current.lead_agent_id && currentMembers.has(current.lead_agent_id)
            ? current.lead_agent_id
            : [...currentMembers][0]!
          : input.leadAgentId;
      if (nextLead !== null && !currentMembers.has(nextLead))
        fail('leadAgentId must be a member of the channel.', 400);
      if (input.addMemberAgentIds?.length) {
        for (const id of input.addMemberAgentIds) {
          await client.query(
            'INSERT INTO agent_channel_members(channel_id,agent_id) VALUES($1,$2) ON CONFLICT DO NOTHING',
            [validId, id],
          );
        }
      }
      if (input.removeMemberAgentIds?.length) {
        await client.query(
          'DELETE FROM agent_channel_members WHERE channel_id=$1 AND agent_id = ANY($2::uuid[])',
          [validId, input.removeMemberAgentIds],
        );
      }
      const { rows } = await client.query<ChannelRow>(
        `UPDATE agent_channels SET
          name=$3,title=$4,instructions=$5,lead_agent_id=$6,isolated=$7,icon=$8::jsonb,
          archived_at=$9,updated_at=now()
         WHERE owner_id=$1 AND id=$2 RETURNING ${channelColumns}`,
        [
          ownerId,
          validId,
          input.name ?? current.name,
          input.title ?? current.title,
          input.instructions ?? current.instructions,
          nextLead,
          input.isolated ?? current.isolated,
          JSON.stringify(input.icon ?? current.icon),
          input.archived === undefined ? current.archived_at : input.archived ? new Date() : null,
        ],
      );
      return toChannel(rows[0]!, [...currentMembers]);
    }, pool);
    options.refresh?.();
    return updated;
  }

  async function resolveRecipients(channelId: string, text: string): Promise<string[]> {
    const channel = await get(channelId);
    if (!channel || channel.archivedAt) fail('Channel not found.', 404);
    const allAgents = await agents.list();
    const members = allAgents.filter((agent) => channel.memberAgentIds.includes(agent.id));
    if (!members.length) return [];
    const mentioned = extractMentionedAgentIds(text, members);
    if (mentioned.length) return mentioned;
    if (channel.leadAgentId && channel.memberAgentIds.includes(channel.leadAgentId))
      return [channel.leadAgentId];
    return [members[0]!.id];
  }

  function registerRoutes(app: FastifyInstance) {
    app.get('/api/agent-channels', async (request) => {
      const includeArchived =
        (request.query as Record<string, string | undefined>).archived === 'true';
      return { channels: await list(includeArchived) };
    });

    app.post('/api/agent-channels', async (request, reply) => {
      const channel = await create(request.body);
      return reply.code(201).send({ channel });
    });

    app.get<{ Params: { id: string } }>('/api/agent-channels/:id', async (request, reply) => {
      const channel = await get(request.params.id);
      if (!channel) return reply.code(404).send({ error: 'Channel not found.' });
      const threadId = await ensureChannelThread(channel.id);
      return { channel, threadId };
    });

    app.patch<{ Params: { id: string } }>('/api/agent-channels/:id', async (request) => {
      const channel = await update(request.params.id, request.body);
      if (channel.archivedAt) await options.onArchived?.(channel.id);
      return { channel };
    });
  }

  return {
    list,
    get,
    create,
    update,
    ensureChannelThread,
    resolveRecipients,
    registerRoutes,
  };
}

export type AgentChannelsService = ReturnType<typeof createAgentChannelsService>;
