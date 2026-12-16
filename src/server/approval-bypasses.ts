import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';

const createBypassSchema = z
  .object({
    scope: z.enum(['app', 'routine', 'timed', 'global']),
    targetId: z.string().trim().min(1).max(120).nullable().optional(),
    durationMinutes: z.number().int().min(1).max(1440).optional(),
  })
  .strict()
  .refine(
    (input) =>
      (input.scope !== 'app' && input.scope !== 'routine') || Boolean(input.targetId?.trim()),
    'app and routine bypasses require targetId.',
  );

export interface ApprovalBypassRecord {
  id: string;
  scope: 'app' | 'routine' | 'timed' | 'global';
  targetId: string | null;
  expiresAt: string | null;
  createdAt: string;
}

interface BypassRow {
  id: string;
  scope: string;
  target_id: string | null;
  expires_at: Date | null;
  created_at: Date;
}

const columns = `id,scope,target_id,expires_at,created_at`;

function toRecord(row: BypassRow): ApprovalBypassRecord {
  return {
    id: row.id,
    scope: row.scope as ApprovalBypassRecord['scope'],
    targetId: row.target_id,
    expiresAt: row.expires_at ? row.expires_at.toISOString() : null,
    createdAt: row.created_at.toISOString(),
  };
}

export function createApprovalBypassesService(options: {
  pool: Pool;
  ownerId: string;
  now?: () => Date;
}) {
  const { pool, ownerId } = options;
  const now = options.now ?? (() => new Date());

  async function listActive(): Promise<ApprovalBypassRecord[]> {
    const { rows } = await pool.query<BypassRow>(
      `SELECT ${columns} FROM approval_bypasses
       WHERE owner_id=$1 AND (expires_at IS NULL OR expires_at > $2)
       ORDER BY created_at DESC`,
      [ownerId, now()],
    );
    return rows.map(toRecord);
  }

  async function create(raw: unknown): Promise<ApprovalBypassRecord> {
    const input = createBypassSchema.parse(raw);
    const id = randomUUID();
    const expiresAt =
      input.scope === 'timed'
        ? new Date(now().getTime() + (input.durationMinutes ?? 60) * 60_000)
        : input.durationMinutes
          ? new Date(now().getTime() + input.durationMinutes * 60_000)
          : null;
    const { rows } = await pool.query<BypassRow>(
      `INSERT INTO approval_bypasses(id,owner_id,scope,target_id,expires_at)
       VALUES($1,$2,$3,$4,$5) RETURNING ${columns}`,
      [id, ownerId, input.scope, input.targetId ?? null, expiresAt],
    );
    return toRecord(rows[0]!);
  }

  async function remove(id: string): Promise<void> {
    const validId = z.uuid().parse(id);
    const result = await pool.query('DELETE FROM approval_bypasses WHERE owner_id=$1 AND id=$2', [
      ownerId,
      validId,
    ]);
    if (!result.rowCount) {
      throw Object.assign(new Error('Approval bypass not found.'), { statusCode: 404 });
    }
  }

  async function isBypassActive(input: { appSlug?: string; routineId?: string }): Promise<boolean> {
    const active = await listActive();
    for (const bypass of active) {
      if (bypass.scope === 'global' || bypass.scope === 'timed') return true;
      if (bypass.scope === 'app' && input.appSlug && bypass.targetId === input.appSlug) return true;
      if (bypass.scope === 'routine' && input.routineId && bypass.targetId === input.routineId)
        return true;
    }
    return false;
  }

  function registerRoutes(app: FastifyInstance) {
    app.get('/api/settings/approval-bypasses', async () => ({
      bypasses: await listActive(),
    }));

    app.post('/api/settings/approval-bypasses', async (request, reply) => {
      const bypass = await create(request.body);
      return reply.code(201).send({ bypass });
    });

    app.delete<{ Params: { id: string } }>(
      '/api/settings/approval-bypasses/:id',
      async (request, reply) => {
        await remove(request.params.id);
        return reply.code(204).send();
      },
    );
  }

  return {
    listActive,
    create,
    remove,
    isBypassActive,
    registerRoutes,
  };
}

export type ApprovalBypassesService = ReturnType<typeof createApprovalBypassesService>;
