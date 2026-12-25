import type { Pool } from 'pg';
import { startsWithWrite } from './approval-policy.ts';

export interface TaintFlags {
  sawUntrusted: boolean;
  sawPrivate: boolean;
}

export const emptyTaint = (): TaintFlags => ({ sawUntrusted: false, sawPrivate: false });

export const isRuleOfTwoTainted = (flags: TaintFlags) => flags.sawUntrusted && flags.sawPrivate;

const none = emptyTaint();
const untrusted: TaintFlags = { sawUntrusted: true, sawPrivate: false };
const personal: TaintFlags = { sawUntrusted: false, sawPrivate: true };
const both: TaintFlags = { sawUntrusted: true, sawPrivate: true };

const downloads =
  /https?:|ftp:|\b(curl|wget|git\s+(clone|fetch|pull)|gh|npx?|pnpm|yarn|pipx?|uvx?|apt|apt-get|fetch|requests|urllib|socket|ssh|nc)\b/i;

export function contentTaint(tool: string, params: unknown): TaintFlags {
  const input = (params ?? {}) as Record<string, unknown>;
  const action = String(input.action ?? '');
  if (tool.startsWith('mcp__')) return startsWithWrite(tool.split('__').at(-1)!) ? none : both;
  switch (tool) {
    case 'web_search':
    case 'fetch_content':
    case 'get_search_content':
    case 'source_check':
    case 'browser':
    case 'flights':
      return untrusted;
    case 'browser_session':
    case 'sign_in':
    case 'computer':
    case 'read_source':
    case 'proactive_issue':
      return both;
    case 'files':
    case 'read':
    case 'grep':
      return personal;
    case 'memory':
      return ['memory_read', 'memory_find', 'history_search'].includes(action) ? personal : none;
    case 'bash':
      return downloads.test(String(input.command ?? '')) ? untrusted : none;
    case 'apps':
      if (action === 'SEARCH_TOOLS') return none;
      if (action === 'CONNECTED_MCP_CALL' || action === 'CONNECTED_CLI') return both;
      return startsWithWrite(action) ? none : both;
    case 'nod':
      return action === 'prepared_list' ? both : none;
    default:
      return none;
  }
}

export function createTaintTracker(options: { pool: Pool; ownerId: string }) {
  const { pool, ownerId } = options;

  async function flagsOf(turns: string, turnId: string): Promise<TaintFlags> {
    const { rows } = await pool.query<{ untrusted: boolean | null; private: boolean | null }>(
      `WITH RECURSIVE line AS (
         SELECT * FROM turns WHERE owner_id=$1 AND id=$2
         UNION SELECT p.* FROM turns p JOIN line c ON p.id=c.parent_turn_id WHERE p.owner_id=$1
       ), seen AS (${turns})
       SELECT bool_or(s.source='event' OR s.channel_task_id IS NOT NULL
           OR COALESCE((s.taint_flags->>'sawUntrusted')::boolean,false)) AS untrusted,
         bool_or(s.source='event' OR s.channel_task_id IS NOT NULL
           OR COALESCE((s.taint_flags->>'sawPrivate')::boolean,false)
           OR EXISTS (SELECT 1 FROM messages m WHERE m.owner_id=$1 AND m.id=s.message_id
             AND jsonb_array_length(m.attachments)>0)) AS private
       FROM seen s`,
      [ownerId, turnId],
    );
    return { sawUntrusted: Boolean(rows[0]?.untrusted), sawPrivate: Boolean(rows[0]?.private) };
  }

  return {
    read: (turnId: string) => flagsOf('SELECT * FROM line', turnId),
    readConversation: (turnId: string) =>
      flagsOf(
        `SELECT * FROM line UNION SELECT t.* FROM turns t
           JOIN turns now ON now.owner_id=$1 AND now.id=$2 JOIN threads th ON th.id=now.thread_id
         WHERE t.owner_id=$1 AND t.thread_id=now.thread_id
           AND (t.session_id=now.session_id OR now.session_id=now.thread_id)
           AND t.created_at>now()-interval '24 hours'
           AND t.created_at>=COALESCE(th.chat_cleared_at,'-infinity')`,
        turnId,
      ),
    async record(turnId: string, flags: TaintFlags) {
      if (!flags.sawUntrusted && !flags.sawPrivate) return;
      await pool.query(
        'UPDATE turns SET taint_flags=taint_flags || $3::jsonb WHERE owner_id=$1 AND id=$2',
        [
          ownerId,
          turnId,
          JSON.stringify({
            ...(flags.sawUntrusted ? { sawUntrusted: true } : {}),
            ...(flags.sawPrivate ? { sawPrivate: true } : {}),
          }),
        ],
      );
    },
  };
}

export type TaintTracker = ReturnType<typeof createTaintTracker>;
