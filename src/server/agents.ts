import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { Pool, PoolClient } from 'pg';
import { z } from 'zod';
import {
  agentAvatarSchema,
  agentSlugPattern,
  memoryScopes,
  sandboxModes,
  type AgentProfile,
} from '../shared/multi-agent.ts';
import type { ModelSelection } from '../shared/models.ts';
import { modelSelectionInput } from './models.ts';
import { transaction } from './transaction.ts';

const agentFields = {
  name: z.string().trim().min(1).max(80),
  title: z.string().trim().max(160),
  description: z.string().trim().max(500),
  instructions: z.string().trim().max(12_000),
  avatar: agentAvatarSchema,
  defaultModel: modelSelectionInput.nullable(),
  backupModels: z.array(modelSelectionInput).max(5),
  sandboxMode: z.enum(sandboxModes),
  browserProfileId: z.uuid().nullable(),
  workspacePath: z.string().trim().min(1).max(512).nullable(),
  memoryScope: z.enum(memoryScopes),
  allowedTools: z.array(z.string().trim().min(1).max(120)).max(200).nullable(),
  skillsOff: z.array(z.string().trim().min(1).max(120)).max(200),
};

const createAgentSchema = z
  .object({
    ...agentFields,
    slug: z.string().trim().min(1).max(48).regex(agentSlugPattern).optional(),
    title: agentFields.title.default(''),
    description: agentFields.description.default(''),
    instructions: agentFields.instructions.default(''),
    avatar: agentFields.avatar.default({}),
    defaultModel: agentFields.defaultModel.optional(),
    backupModels: agentFields.backupModels.default([]),
    sandboxMode: agentFields.sandboxMode.default('daytona'),
    browserProfileId: agentFields.browserProfileId.optional(),
    workspacePath: agentFields.workspacePath.optional(),
    memoryScope: agentFields.memoryScope.default('shared_and_self'),
    allowedTools: agentFields.allowedTools.optional(),
    skillsOff: agentFields.skillsOff.default([]),
  })
  .strict();

const updateAgentSchema = z
  .object({ ...agentFields, archived: z.boolean() })
  .partial()
  .strict()
  .refine((value) => Object.keys(value).length > 0);

interface AgentRow {
  id: string;
  slug: string;
  name: string;
  title: string;
  description: string;
  instructions: string;
  avatar: unknown;
  default_model: unknown;
  backup_models: unknown;
  sandbox_mode: string;
  browser_profile_id: string | null;
  workspace_path: string | null;
  memory_scope: string;
  allowed_tools: unknown;
  skills_off: string[] | null;
  is_default: boolean;
  archived_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

const agentColumns = `id,slug,name,title,description,instructions,avatar,default_model,backup_models,sandbox_mode,browser_profile_id,workspace_path,memory_scope,allowed_tools,skills_off,is_default,archived_at,created_at,updated_at`;

function slugify(name: string) {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return base || 'mate';
}

function toProfile(row: AgentRow): AgentProfile {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    title: row.title,
    description: row.description,
    instructions: row.instructions,
    avatar: (row.avatar ?? {}) as AgentProfile['avatar'],
    defaultModel: (row.default_model ?? null) as ModelSelection | null,
    backupModels: (Array.isArray(row.backup_models) ? row.backup_models : []) as ModelSelection[],
    sandboxMode: row.sandbox_mode as AgentProfile['sandboxMode'],
    browserProfileId: row.browser_profile_id,
    workspacePath: row.workspace_path,
    memoryScope: row.memory_scope as AgentProfile['memoryScope'],
    allowedTools: Array.isArray(row.allowed_tools) ? (row.allowed_tools as string[]) : null,
    skillsOff: row.skills_off ?? [],
    isDefault: row.is_default,
    archivedAt: row.archived_at ? row.archived_at.toISOString() : null,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

function fail(message: string, statusCode = 400): never {
  throw Object.assign(new Error(message), { statusCode });
}

export function createAgentsService(options: {
  pool: Pool;
  ownerId: string;
  refresh?: () => void;
  stopWork?: (agentId: string) => Promise<void>;
}) {
  const { pool, ownerId } = options;

  async function freeSlug(client: PoolClient, desired: string) {
    const { rows } = await client.query<{ slug: string }>(
      'SELECT slug FROM agents WHERE owner_id=$1 AND (slug=$2 OR slug LIKE $3)',
      [ownerId, desired, `${desired}-%`],
    );
    const taken = new Set(rows.map((row) => row.slug));
    if (!taken.has(desired)) return desired;
    for (let suffix = 2; ; suffix++) {
      const candidate = `${desired.slice(0, 44 - String(suffix).length)}-${suffix}`;
      if (!taken.has(candidate)) return candidate;
    }
  }

  async function ensureDefaultAgent(client?: PoolClient): Promise<AgentProfile> {
    const run = async (db: PoolClient) => {
      const existing = await db.query<AgentRow>(
        `SELECT ${agentColumns} FROM agents WHERE owner_id=$1 AND is_default=true LIMIT 1`,
        [ownerId],
      );
      if (existing.rows[0]) return toProfile(existing.rows[0]);
      const id = randomUUID();
      const slug = await freeSlug(db, 'main');
      const inserted = await db.query<AgentRow>(
        `INSERT INTO agents(id,owner_id,slug,name,title,instructions,avatar,is_default)
         VALUES($1,$2,$3,$4,$5,$6,$7::jsonb,true)
         ON CONFLICT (owner_id, slug) DO UPDATE SET updated_at=agents.updated_at
         RETURNING ${agentColumns}`,
        [
          id,
          ownerId,
          slug,
          'Mates',
          'Primary coordinator',
          '',
          JSON.stringify({ species: 'orbkin' }),
        ],
      );
      return toProfile(inserted.rows[0]!);
    };
    return client ? run(client) : transaction(run, pool);
  }

  async function list(includeArchived = false): Promise<AgentProfile[]> {
    await ensureDefaultAgent();
    const { rows } = await pool.query<AgentRow>(
      `SELECT ${agentColumns} FROM agents WHERE owner_id=$1 ${
        includeArchived ? '' : 'AND archived_at IS NULL'
      } ORDER BY is_default DESC, created_at ASC`,
      [ownerId],
    );
    return rows.map(toProfile);
  }

  async function get(id: string): Promise<AgentProfile | null> {
    const parsed = z.uuid().safeParse(id);
    if (!parsed.success) return null;
    const { rows } = await pool.query<AgentRow>(
      `SELECT ${agentColumns} FROM agents WHERE owner_id=$1 AND id=$2`,
      [ownerId, parsed.data],
    );
    return rows[0] ? toProfile(rows[0]) : null;
  }

  async function getBySlug(slug: string): Promise<AgentProfile | null> {
    const { rows } = await pool.query<AgentRow>(
      `SELECT ${agentColumns} FROM agents WHERE owner_id=$1 AND slug=$2 AND archived_at IS NULL`,
      [ownerId, slug.toLowerCase()],
    );
    return rows[0] ? toProfile(rows[0]) : null;
  }

  async function create(raw: unknown): Promise<AgentProfile> {
    const input = createAgentSchema.parse(raw);
    const created = await transaction(async (client) => {
      const slug = input.slug
        ? await freeSlug(client, input.slug)
        : await freeSlug(client, slugify(input.name));
      const id = randomUUID();
      const { rows } = await client.query<AgentRow>(
        `INSERT INTO agents(
          id,owner_id,slug,name,title,instructions,avatar,default_model,backup_models,
          sandbox_mode,browser_profile_id,workspace_path,memory_scope,allowed_tools,description,skills_off
         ) VALUES($1,$2,$3,$4,$5,$6,$7::jsonb,$8::jsonb,$9::jsonb,$10,$11,$12,$13,$14::jsonb,$15,$16::text[])
         RETURNING ${agentColumns}`,
        [
          id,
          ownerId,
          slug,
          input.name,
          input.title,
          input.instructions,
          JSON.stringify(input.avatar),
          input.defaultModel ? JSON.stringify(input.defaultModel) : null,
          JSON.stringify(input.backupModels),
          input.sandboxMode,
          input.browserProfileId ?? null,
          input.workspacePath ?? null,
          input.memoryScope,
          input.allowedTools ? JSON.stringify(input.allowedTools) : null,
          input.description,
          input.skillsOff,
        ],
      );
      await ensureDmThreadWithClient(client, id, false);
      return toProfile(rows[0]!);
    }, pool);
    options.refresh?.();
    return created;
  }

  async function update(id: string, raw: unknown): Promise<AgentProfile> {
    const agentId = z.uuid().parse(id);
    const input = updateAgentSchema.parse(raw);
    const updated = await transaction(async (client) => {
      const existing = await client.query<AgentRow>(
        `SELECT ${agentColumns} FROM agents WHERE owner_id=$1 AND id=$2 FOR UPDATE`,
        [ownerId, agentId],
      );
      const current = existing.rows[0];
      if (!current) fail('Agent not found.', 404);
      if (input.archived && current.is_default) fail('The default agent cannot be archived.', 400);
      const { rows } = await client.query<AgentRow>(
        `UPDATE agents SET
          name=$3,
          title=$4,
          instructions=$5,
          avatar=$6::jsonb,
          default_model=$7::jsonb,
          backup_models=$8::jsonb,
          sandbox_mode=$9,
          browser_profile_id=$10,
          workspace_path=$11,
          memory_scope=$12,
          allowed_tools=$13::jsonb,
          archived_at=$14,
          description=$15,
          skills_off=$16::text[],
          updated_at=now()
         WHERE owner_id=$1 AND id=$2
         RETURNING ${agentColumns}`,
        [
          ownerId,
          agentId,
          input.name ?? current.name,
          input.title ?? current.title,
          input.instructions ?? current.instructions,
          JSON.stringify(input.avatar ?? current.avatar),
          input.defaultModel === undefined
            ? current.default_model
              ? JSON.stringify(current.default_model)
              : null
            : input.defaultModel
              ? JSON.stringify(input.defaultModel)
              : null,
          JSON.stringify(input.backupModels ?? current.backup_models),
          input.sandboxMode ?? current.sandbox_mode,
          input.browserProfileId === undefined
            ? current.browser_profile_id
            : input.browserProfileId,
          input.workspacePath === undefined ? current.workspace_path : input.workspacePath,
          input.memoryScope ?? current.memory_scope,
          input.allowedTools === undefined
            ? current.allowed_tools
              ? JSON.stringify(current.allowed_tools)
              : null
            : input.allowedTools
              ? JSON.stringify(input.allowedTools)
              : null,
          input.archived === undefined ? current.archived_at : input.archived ? new Date() : null,
          input.description ?? current.description,
          input.skillsOff ?? current.skills_off ?? [],
        ],
      );
      return toProfile(rows[0]!);
    }, pool);
    options.refresh?.();
    return updated;
  }

  async function remove(id: string): Promise<void> {
    const agentId = z.uuid().parse(id);
    await transaction(async (client) => {
      const existing = await client.query<{ is_default: boolean }>(
        'SELECT is_default FROM agents WHERE owner_id=$1 AND id=$2 FOR UPDATE',
        [ownerId, agentId],
      );
      if (!existing.rows[0]) fail('Agent not found.', 404);
      if (existing.rows[0].is_default) fail('The default agent cannot be deleted.', 400);
      await client.query(
        `UPDATE threads SET archived_at=now() WHERE owner_id=$1 AND agent_id=$2 AND archived_at IS NULL`,
        [ownerId, agentId],
      );
      await client.query(
        `UPDATE channel_tasks SET status='cancelled',finished_at=now()
         WHERE owner_id=$1 AND (owner_agent_id=$2 OR assignee_agent_id=$2)
           AND status IN ('queued','blocked','running','waiting')`,
        [ownerId, agentId],
      );
      await client.query('DELETE FROM agents WHERE owner_id=$1 AND id=$2', [ownerId, agentId]);
    }, pool);
    options.refresh?.();
  }

  async function ensureDmThreadWithClient(
    client: PoolClient,
    agentId: string,
    isDefault: boolean,
  ): Promise<string> {
    if (isDefault) {
      const primary = await client.query<{ id: string }>(
        `SELECT id FROM threads WHERE owner_id=$1 AND archived_at IS NULL AND kind='primary' LIMIT 1`,
        [ownerId],
      );
      if (primary.rows[0]) {
        await client.query('UPDATE threads SET agent_id=$2 WHERE id=$1 AND agent_id IS NULL', [
          primary.rows[0].id,
          agentId,
        ]);
        return primary.rows[0].id;
      }
      const createdId = randomUUID();
      const inserted = await client.query<{ id: string }>(
        `INSERT INTO threads(id,owner_id,kind,agent_id) VALUES($1,$2,'primary',$3)
         ON CONFLICT (owner_id) WHERE archived_at IS NULL AND kind='primary'
         DO UPDATE SET updated_at=threads.updated_at RETURNING id`,
        [createdId, ownerId, agentId],
      );
      return inserted.rows[0]!.id;
    }
    const existing = await client.query<{ id: string }>(
      `SELECT id FROM threads WHERE owner_id=$1 AND agent_id=$2 AND kind='agent_dm' AND archived_at IS NULL LIMIT 1`,
      [ownerId, agentId],
    );
    if (existing.rows[0]) return existing.rows[0].id;
    const id = randomUUID();
    const inserted = await client.query<{ id: string }>(
      `INSERT INTO threads(id,owner_id,kind,agent_id) VALUES($1,$2,'agent_dm',$3)
       ON CONFLICT (owner_id,agent_id) WHERE archived_at IS NULL AND kind='agent_dm' AND agent_id IS NOT NULL
       DO UPDATE SET updated_at=threads.updated_at RETURNING id`,
      [id, ownerId, agentId],
    );
    return inserted.rows[0]!.id;
  }

  async function ensureDmThread(agentId: string, client?: PoolClient): Promise<string> {
    const validId = z.uuid().parse(agentId);
    const run = async (db: PoolClient) => {
      const found = await db.query<{ is_default: boolean }>(
        'SELECT is_default FROM agents WHERE owner_id=$1 AND id=$2',
        [ownerId, validId],
      );
      if (!found.rows[0]) fail('Agent not found.', 404);
      return ensureDmThreadWithClient(db, validId, found.rows[0].is_default);
    };
    return client ? run(client) : transaction(run, pool);
  }

  function registerRoutes(app: FastifyInstance) {
    app.get('/api/agents', async (request) => {
      const includeArchived =
        (request.query as Record<string, string | undefined>).archived === 'true';
      const agents = await list(includeArchived);
      const { rows } = await pool.query<{
        agentId: string;
        text: string;
        at: Date;
        failed: boolean;
        replies: number;
      }>(
        `SELECT t.agent_id AS "agentId", COALESCE(m.display_text, m.text) AS text, m.created_at AS at,
           COALESCE(m.presentation->>'type'='schedule-run' AND m.presentation->>'outcome'='failed', false) AS failed,
           (SELECT count(*)::int FROM messages r WHERE r.owner_id=t.owner_id AND r.thread_id=t.id
             AND r.role='assistant' AND r.hidden_at IS NULL) AS replies
         FROM threads t CROSS JOIN LATERAL (
           SELECT * FROM messages l WHERE l.thread_id=t.id AND l.owner_id=t.owner_id
             AND l.hidden_at IS NULL AND l.text<>'' ORDER BY l.created_at DESC, l.id DESC LIMIT 1) m
         WHERE t.owner_id=$1 AND t.kind='agent_dm' AND t.archived_at IS NULL`,
        [ownerId],
      );
      const latest = new Map(rows.map((row) => [row.agentId, row]));
      return {
        agents: agents.map((agent) => {
          const row = latest.get(agent.id);
          return row
            ? {
                ...agent,
                latest: {
                  text: row.text,
                  at: row.at.toISOString(),
                  replies: row.replies,
                  ...(row.failed ? { failed: true } : {}),
                },
              }
            : agent;
        }),
      };
    });

    app.post('/api/agents', async (request, reply) => {
      const agent = await create(request.body);
      return reply.code(201).send({ agent });
    });

    app.get<{ Params: { id: string } }>('/api/agents/:id', async (request, reply) => {
      const agent = await get(request.params.id);
      if (!agent) return reply.code(404).send({ error: 'Agent not found.' });
      const threadId = await ensureDmThread(agent.id);
      return { agent, threadId };
    });

    app.patch<{ Params: { id: string } }>('/api/agents/:id', async (request) => {
      const agent = await update(request.params.id, request.body);
      if (agent.archivedAt) await options.stopWork?.(agent.id);
      return { agent };
    });
  }

  return {
    ensureDefaultAgent,
    list,
    get,
    getBySlug,
    create,
    update,
    remove,
    ensureDmThread,
    registerRoutes,
  };
}

export type AgentsService = ReturnType<typeof createAgentsService>;
