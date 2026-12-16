import type { Pool } from 'pg';

export interface TaintFlags {
  sawUntrusted: boolean;
  sawPrivate: boolean;
  untrustedSources: string[];
  privateSources: string[];
}

export function emptyTaint(): TaintFlags {
  return {
    sawUntrusted: false,
    sawPrivate: false,
    untrustedSources: [],
    privateSources: [],
  };
}

export function parseTaint(raw: unknown): TaintFlags {
  if (!raw || typeof raw !== 'object') return emptyTaint();
  const value = raw as Record<string, unknown>;
  return {
    sawUntrusted: Boolean(value.sawUntrusted),
    sawPrivate: Boolean(value.sawPrivate),
    untrustedSources: Array.isArray(value.untrustedSources)
      ? value.untrustedSources.filter((item): item is string => typeof item === 'string')
      : [],
    privateSources: Array.isArray(value.privateSources)
      ? value.privateSources.filter((item): item is string => typeof item === 'string')
      : [],
  };
}

export function mergeTaint(a: TaintFlags, b: TaintFlags): TaintFlags {
  return {
    sawUntrusted: a.sawUntrusted || b.sawUntrusted,
    sawPrivate: a.sawPrivate || b.sawPrivate,
    untrustedSources: [...new Set([...a.untrustedSources, ...b.untrustedSources])].slice(0, 32),
    privateSources: [...new Set([...a.privateSources, ...b.privateSources])].slice(0, 32),
  };
}

export function isRuleOfTwoTainted(flags: TaintFlags): boolean {
  return flags.sawUntrusted && flags.sawPrivate;
}

export function createTaintTracker(options: { pool: Pool; ownerId: string }) {
  const { pool, ownerId } = options;

  async function read(turnId: string): Promise<TaintFlags> {
    const { rows } = await pool.query<{ taint_flags: unknown; parent_turn_id: string | null }>(
      'SELECT taint_flags, parent_turn_id FROM turns WHERE owner_id=$1 AND id=$2',
      [ownerId, turnId],
    );
    const row = rows[0];
    if (!row) return emptyTaint();
    let current = parseTaint(row.taint_flags);
    if (row.parent_turn_id) {
      const parent = await read(row.parent_turn_id);
      current = mergeTaint(parent, current);
    }
    return current;
  }

  async function record(
    turnId: string,
    kind: 'untrusted' | 'private',
    source: string,
  ): Promise<TaintFlags> {
    const existing = await read(turnId);
    const next = mergeTaint(
      existing,
      kind === 'untrusted'
        ? { sawUntrusted: true, sawPrivate: false, untrustedSources: [source], privateSources: [] }
        : { sawUntrusted: false, sawPrivate: true, untrustedSources: [], privateSources: [source] },
    );
    await pool.query('UPDATE turns SET taint_flags=$3::jsonb WHERE owner_id=$1 AND id=$2', [
      ownerId,
      turnId,
      JSON.stringify(next),
    ]);
    return next;
  }

  return {
    read,
    recordUntrusted: (turnId: string, source: string) => record(turnId, 'untrusted', source),
    recordPrivate: (turnId: string, source: string) => record(turnId, 'private', source),
  };
}

export type TaintTracker = ReturnType<typeof createTaintTracker>;
