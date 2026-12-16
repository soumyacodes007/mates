import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import { transaction } from './transaction.ts';

const createProfileSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
  })
  .strict();

export interface BrowserProfileRecord {
  id: string;
  name: string;
  storagePath: string;
  leasedByTurnId: string | null;
  leasedAt: string | null;
  lastSyncedAt: string | null;
  createdAt: string;
}

interface ProfileRow {
  id: string;
  name: string;
  storage_path: string;
  leased_by_turn_id: string | null;
  leased_at: Date | null;
  last_synced_at: Date | null;
  created_at: Date;
}

const columns = `id,name,storage_path,leased_by_turn_id,leased_at,last_synced_at,created_at`;
const defaultLeaseTtlMs = 30 * 60_000;

function toRecord(row: ProfileRow): BrowserProfileRecord {
  return {
    id: row.id,
    name: row.name,
    storagePath: row.storage_path,
    leasedByTurnId: row.leased_by_turn_id,
    leasedAt: row.leased_at ? row.leased_at.toISOString() : null,
    lastSyncedAt: row.last_synced_at ? row.last_synced_at.toISOString() : null,
    createdAt: row.created_at.toISOString(),
  };
}

function fail(message: string, statusCode = 400): never {
  throw Object.assign(new Error(message), { statusCode });
}

export function profileRuntimePaths(profileId: string, volumeRoot = '/data/browser-profiles') {
  const safeId = z.uuid().parse(profileId);
  return {
    persistentDir: `${volumeRoot.replace(/\/+$/, '')}/${safeId}`,
    localDir: `/tmp/mates-profiles/${safeId}`,
    cacheDir: `/tmp/mates-cache/${safeId}`,
  };
}

export function buildProfileLaunchSyncCommand(
  profileId: string,
  volumeRoot = '/data/browser-profiles',
) {
  const { persistentDir, localDir, cacheDir } = profileRuntimePaths(profileId, volumeRoot);
  return [
    `mkdir -p "${persistentDir}" "${localDir}" "${cacheDir}"`,
    `cp -a "${persistentDir}/." "${localDir}/" 2>/dev/null || true`,
    `rm -f "${localDir}/SingletonLock" "${localDir}/SingletonSocket" "${localDir}/SingletonCookie" "${localDir}/Default/LOCK"`,
  ].join(' && ');
}

export function buildProfileFlushSyncCommand(
  profileId: string,
  volumeRoot = '/data/browser-profiles',
) {
  const { persistentDir, localDir } = profileRuntimePaths(profileId, volumeRoot);
  return [
    `mkdir -p "${persistentDir}"`,
    `rm -f "${localDir}/SingletonLock" "${localDir}/SingletonSocket" "${localDir}/SingletonCookie" "${localDir}/Default/LOCK"`,
    `cp -a "${localDir}/." "${persistentDir}/" 2>/dev/null || true`,
  ].join(' && ');
}

export function createBrowserProfilesService(options: {
  pool: Pool;
  ownerId: string;
  volumeRoot?: string;
}) {
  const { pool, ownerId } = options;
  const volumeRoot = options.volumeRoot ?? '/data/browser-profiles';

  async function list(): Promise<BrowserProfileRecord[]> {
    const { rows } = await pool.query<ProfileRow>(
      `SELECT ${columns} FROM browser_profiles WHERE owner_id=$1 ORDER BY created_at ASC`,
      [ownerId],
    );
    return rows.map(toRecord);
  }

  async function get(profileId: string): Promise<BrowserProfileRecord | null> {
    const parsed = z.uuid().safeParse(profileId);
    if (!parsed.success) return null;
    const { rows } = await pool.query<ProfileRow>(
      `SELECT ${columns} FROM browser_profiles WHERE owner_id=$1 AND id=$2`,
      [ownerId, parsed.data],
    );
    return rows[0] ? toRecord(rows[0]) : null;
  }

  async function create(raw: unknown): Promise<BrowserProfileRecord> {
    const input = createProfileSchema.parse(raw);
    const id = randomUUID();
    const { persistentDir } = profileRuntimePaths(id, volumeRoot);
    const { rows } = await pool.query<ProfileRow>(
      `INSERT INTO browser_profiles(id,owner_id,name,storage_path) VALUES($1,$2,$3,$4) RETURNING ${columns}`,
      [id, ownerId, input.name, persistentDir],
    );
    return toRecord(rows[0]!);
  }

  async function remove(profileId: string): Promise<void> {
    const validId = z.uuid().parse(profileId);
    const result = await pool.query(
      'DELETE FROM browser_profiles WHERE owner_id=$1 AND id=$2 AND leased_by_turn_id IS NULL',
      [ownerId, validId],
    );
    if (!result.rowCount) {
      const existing = await get(validId);
      if (!existing) fail('Browser profile not found.', 404);
      fail('Browser profile is currently in use by an active turn.', 409);
    }
  }

  async function acquireLease(
    profileId: string,
    turnId: string,
    ttlMs = defaultLeaseTtlMs,
  ): Promise<BrowserProfileRecord> {
    const validProfile = z.uuid().parse(profileId);
    const validTurn = z.uuid().parse(turnId);
    return transaction(async (client) => {
      const { rows } = await client.query<ProfileRow>(
        `SELECT ${columns} FROM browser_profiles WHERE owner_id=$1 AND id=$2 FOR UPDATE`,
        [ownerId, validProfile],
      );
      const current = rows[0];
      if (!current) fail('Browser profile not found.', 404);
      const expired =
        current.leased_at !== null && Date.now() - current.leased_at.getTime() > ttlMs;
      if (current.leased_by_turn_id && current.leased_by_turn_id !== validTurn && !expired) {
        fail('Browser profile is already leased by another active task.', 409);
      }
      const { rows: updated } = await client.query<ProfileRow>(
        `UPDATE browser_profiles SET leased_by_turn_id=$3, leased_at=now()
         WHERE owner_id=$1 AND id=$2 RETURNING ${columns}`,
        [ownerId, validProfile, validTurn],
      );
      return toRecord(updated[0]!);
    }, pool);
  }

  async function releaseLease(
    profileId: string,
    turnId: string,
    synced = false,
  ): Promise<BrowserProfileRecord | null> {
    const validProfile = z.uuid().parse(profileId);
    const validTurn = z.uuid().parse(turnId);
    const { rows } = await pool.query<ProfileRow>(
      `UPDATE browser_profiles
       SET leased_by_turn_id=NULL, leased_at=NULL,
           last_synced_at=CASE WHEN $4 THEN now() ELSE last_synced_at END
       WHERE owner_id=$1 AND id=$2 AND (leased_by_turn_id=$3 OR leased_by_turn_id IS NULL)
       RETURNING ${columns}`,
      [ownerId, validProfile, validTurn, synced],
    );
    return rows[0] ? toRecord(rows[0]) : null;
  }

  function registerRoutes(app: FastifyInstance) {
    app.get('/api/browser-profiles', async () => ({ profiles: await list() }));

    app.post('/api/browser-profiles', async (request, reply) => {
      const profile = await create(request.body);
      return reply.code(201).send({ profile });
    });

    app.delete<{ Params: { id: string } }>('/api/browser-profiles/:id', async (request, reply) => {
      await remove(request.params.id);
      return reply.code(204).send();
    });
  }

  return {
    list,
    get,
    create,
    remove,
    acquireLease,
    releaseLease,
    registerRoutes,
  };
}

export type BrowserProfilesService = ReturnType<typeof createBrowserProfilesService>;
