import { logFailure } from './failure-log.ts';
import pg from 'pg';
import { databaseUrl, ownerId } from './config.ts';
import { locksTable } from './locks.ts';
import { transaction } from './transaction.ts';

function poolSize(value: string | undefined, fallback: number) {
  const size = value === undefined ? fallback : Number(value);
  if (!Number.isSafeInteger(size) || size < 1)
    throw new Error('The database pool size must be a positive whole number.');
  return size;
}

export function createPool(config: pg.PoolConfig) {
  const created = new pg.Pool({
    connectionTimeoutMillis: 10_000,
    query_timeout: 30_000,
    keepAlive: true,
    keepAliveInitialDelayMillis: 10_000,
    ...config,
  });
  created.on('error', (error) => logFailure('database_idle_error', error));
  return created;
}

export const pool = createPool({
  connectionString: databaseUrl,
  max: poolSize(process.env.DATABASE_POOL_MAX, 12),
});

const cancellationQueues = new WeakMap<pg.Pool, Promise<void>>();

export async function cancellationTransaction<T>(
  action: (client: pg.PoolClient) => Promise<T>,
  database = pool,
) {
  const previous = cancellationQueues.get(database);
  let resume!: () => void;
  const queued = new Promise<void>((resolve) => {
    resume = resolve;
  });
  cancellationQueues.set(database, queued);
  await previous;
  try {
    const control = createPool({
      ...database.options,
      password: database.options.password,
      max: 1,
      min: 0,
    });
    try {
      return await transaction(action, control);
    } finally {
      await control.end();
    }
  } finally {
    resume();
    if (cancellationQueues.get(database) === queued) cancellationQueues.delete(database);
  }
}

export async function initializeDatabase() {
  if (!databaseUrl)
    throw new Error('Run pnpm run dev to configure the local database, or set DATABASE_URL.');
  await pool.query(`
    ${locksTable};
    CREATE TABLE IF NOT EXISTS threads (
      id uuid PRIMARY KEY, owner_id text NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
      archived_at timestamptz
    );
    ALTER TABLE threads ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'primary';
    ALTER TABLE threads ADD COLUMN IF NOT EXISTS agent_id uuid;
    ALTER TABLE threads ADD COLUMN IF NOT EXISTS agent_channel_id uuid;
    DROP INDEX IF EXISTS threads_active_owner;
    CREATE UNIQUE INDEX IF NOT EXISTS threads_active_primary ON threads(owner_id) WHERE archived_at IS NULL AND kind='primary';
    CREATE UNIQUE INDEX IF NOT EXISTS threads_active_agent ON threads(owner_id,agent_id) WHERE archived_at IS NULL AND kind='agent_dm' AND agent_id IS NOT NULL;
    CREATE UNIQUE INDEX IF NOT EXISTS threads_active_channel ON threads(owner_id,agent_channel_id) WHERE archived_at IS NULL AND kind='channel' AND agent_channel_id IS NOT NULL;
    ALTER TABLE threads ADD COLUMN IF NOT EXISTS observer_session_id uuid NOT NULL DEFAULT gen_random_uuid();
    ALTER TABLE threads ADD COLUMN IF NOT EXISTS chat_restarted_at timestamptz;
    ALTER TABLE threads ADD COLUMN IF NOT EXISTS chat_cleared_at timestamptz;
    CREATE TABLE IF NOT EXISTS turns (
      id uuid PRIMARY KEY, owner_id text NOT NULL, thread_id uuid NOT NULL REFERENCES threads(id),
      session_id uuid NOT NULL, source text NOT NULL, source_id text, message_id uuid, prompt text NOT NULL,
      channel text NOT NULL DEFAULT 'web', channel_source_id text, status text NOT NULL DEFAULT 'queued', waiting_reason text,
      background boolean NOT NULL DEFAULT false, error text,
      created_at timestamptz NOT NULL DEFAULT now(), started_at timestamptz, finished_at timestamptz
    );
    ALTER TABLE turns ADD COLUMN IF NOT EXISTS channel_source_id text;
    ALTER TABLE turns ADD COLUMN IF NOT EXISTS parent_turn_id uuid;
    ALTER TABLE turns ADD COLUMN IF NOT EXISTS proactive boolean NOT NULL DEFAULT false;
    ALTER TABLE turns ADD COLUMN IF NOT EXISTS start_after timestamptz;
    ALTER TABLE turns ADD COLUMN IF NOT EXISTS withdrawn boolean NOT NULL DEFAULT false;
    ALTER TABLE turns ADD COLUMN IF NOT EXISTS context_exhausted boolean NOT NULL DEFAULT false;
    ALTER TABLE turns ADD COLUMN IF NOT EXISTS outside_action_at timestamptz;
    ALTER TABLE turns ADD COLUMN IF NOT EXISTS agent_id uuid;
    ALTER TABLE turns ADD COLUMN IF NOT EXISTS channel_task_id uuid;
    ALTER TABLE turns ADD COLUMN IF NOT EXISTS taint_flags jsonb NOT NULL DEFAULT '{}'::jsonb;
    CREATE INDEX IF NOT EXISTS turns_withdrawn_message ON turns(message_id) WHERE withdrawn;
    CREATE INDEX IF NOT EXISTS turns_reaction_message ON turns(owner_id,message_id) WHERE starts_with(source_id,'reaction-reply:');
    CREATE OR REPLACE FUNCTION turns_session() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
      NEW.session_id := COALESCE(NEW.session_id, CASE WHEN NEW.background THEN NEW.id ELSE NEW.thread_id END);
      RETURN NEW;
    END $$;
    DROP TRIGGER IF EXISTS turns_session ON turns;
    CREATE TRIGGER turns_session BEFORE INSERT ON turns FOR EACH ROW EXECUTE FUNCTION turns_session();
    CREATE INDEX IF NOT EXISTS turns_session_queue ON turns(session_id,status);
    CREATE UNIQUE INDEX IF NOT EXISTS turns_owner_source ON turns(owner_id,source_id) WHERE source_id IS NOT NULL;
    CREATE INDEX IF NOT EXISTS turns_thread_queue ON turns(thread_id,status,created_at,id);
    CREATE INDEX IF NOT EXISTS turns_owner_time ON turns(owner_id,created_at,id);
    CREATE UNIQUE INDEX IF NOT EXISTS turns_proactive_queued ON turns(owner_id,thread_id) WHERE proactive AND source='event' AND status='queued';
    CREATE TABLE IF NOT EXISTS turn_events (
      id uuid PRIMARY KEY, turn_id uuid NOT NULL REFERENCES turns(id), type text NOT NULL,
      summary text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS turn_events_turn_time ON turn_events(turn_id,created_at);
    CREATE INDEX IF NOT EXISTS turn_events_progress ON turn_events(turn_id,created_at,id) WHERE type IN ('step','steered');
    ALTER TABLE turn_events ADD COLUMN IF NOT EXISTS run_id uuid;
    ALTER TABLE turn_events ADD COLUMN IF NOT EXISTS parent_run_id uuid;
    ALTER TABLE turn_events ADD COLUMN IF NOT EXISTS session_id uuid;
    ALTER TABLE turn_events ADD COLUMN IF NOT EXISTS browser_id text;
    ALTER TABLE turn_events ADD COLUMN IF NOT EXISTS detail text;
    ALTER TABLE turn_events ADD COLUMN IF NOT EXISTS call_id uuid;
    ALTER TABLE turn_events ADD COLUMN IF NOT EXISTS site text;
    ALTER TABLE turn_events ADD COLUMN IF NOT EXISTS command jsonb;
    CREATE INDEX IF NOT EXISTS turn_events_call ON turn_events(turn_id,call_id) WHERE call_id IS NOT NULL;
    CREATE TABLE IF NOT EXISTS model_call_traces (
      id uuid PRIMARY KEY, owner_id text NOT NULL, turn_id uuid NOT NULL REFERENCES turns(id) ON DELETE CASCADE,
      call jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS model_call_traces_turn ON model_call_traces(turn_id,created_at);
    CREATE INDEX IF NOT EXISTS model_call_traces_age ON model_call_traces(created_at);
    CREATE TABLE IF NOT EXISTS messages (
      id uuid PRIMARY KEY, owner_id text NOT NULL, role text NOT NULL, text text NOT NULL,
      display_text text,
      thread_id uuid REFERENCES threads(id), turn_id uuid REFERENCES turns(id),
      attachments jsonb NOT NULL DEFAULT '[]', created_at timestamptz NOT NULL DEFAULT now(),
      stream_id text, reaction text, assistant_reaction text, assistant_reacted_at timestamptz,
      reaction_revision integer NOT NULL DEFAULT 0, reply_to_message_id uuid REFERENCES messages(id),
      hidden_at timestamptz
    );
    ALTER TABLE messages ADD COLUMN IF NOT EXISTS reply_quote text;
    CREATE TABLE IF NOT EXISTS feedback_drafts (
      id uuid PRIMARY KEY, owner_id text NOT NULL, thread_id uuid NOT NULL,
      summary text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS feedback_drafts_thread ON feedback_drafts(owner_id,thread_id,created_at);
    ALTER TABLE messages ADD COLUMN IF NOT EXISTS display_text text;
    ALTER TABLE messages ADD COLUMN IF NOT EXISTS audio_caption text;
    ALTER TABLE messages ADD COLUMN IF NOT EXISTS suggestions jsonb;
    CREATE INDEX IF NOT EXISTS messages_task_suggestions ON messages(thread_id) WHERE suggestions IS NOT NULL;
    ALTER TABLE messages ADD COLUMN IF NOT EXISTS presentation jsonb;
    ALTER TABLE messages ADD COLUMN IF NOT EXISTS answer_choices jsonb;
    ALTER TABLE messages ADD COLUMN IF NOT EXISTS question_answer jsonb;
    ALTER TABLE messages ADD COLUMN IF NOT EXISTS approval_answer boolean;
    CREATE INDEX IF NOT EXISTS messages_question_answer_reply ON messages(reply_to_message_id) WHERE question_answer IS NOT NULL;
    ALTER TABLE messages ADD COLUMN IF NOT EXISTS delivered_channel text;
    ALTER TABLE messages ADD COLUMN IF NOT EXISTS hidden_at timestamptz;
    ALTER TABLE messages ADD COLUMN IF NOT EXISTS sender_kind text NOT NULL DEFAULT 'owner';
    ALTER TABLE messages ADD COLUMN IF NOT EXISTS sender_agent_id uuid;
    ALTER TABLE messages ADD COLUMN IF NOT EXISTS channel_task_id uuid;
    ALTER TABLE turns ADD COLUMN IF NOT EXISTS handoff_browser_id text;
    DROP INDEX IF EXISTS messages_hidden_thread;
    CREATE INDEX IF NOT EXISTS messages_hidden_thread_recent ON messages(owner_id,thread_id,hidden_at DESC,id DESC) WHERE hidden_at IS NOT NULL;
    DROP INDEX IF EXISTS messages_owner_agent_reaction_time;
    CREATE TABLE IF NOT EXISTS approvals (
      id uuid PRIMARY KEY, owner_id text NOT NULL, thread_id uuid REFERENCES threads(id),
      turn_id uuid REFERENCES turns(id), execution_turn_id uuid REFERENCES turns(id),
      action text NOT NULL, args jsonb NOT NULL, status text NOT NULL DEFAULT 'pending',
      created_at timestamptz NOT NULL DEFAULT now(),
      source_message_id uuid REFERENCES messages(id) ON DELETE SET NULL,
      confirmation_message_id uuid REFERENCES messages(id) ON DELETE SET NULL,
      result jsonb
    );
    ALTER TABLE approvals ADD COLUMN IF NOT EXISTS instruction_change jsonb;
    ALTER TABLE approvals ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now(),
      ADD COLUMN IF NOT EXISTS expected_revision integer,
      ADD COLUMN IF NOT EXISTS details jsonb,
      ADD COLUMN IF NOT EXISTS title text,
      ADD COLUMN IF NOT EXISTS decline text,
      ADD COLUMN IF NOT EXISTS card_question text;
    CREATE INDEX IF NOT EXISTS approvals_turn ON approvals(turn_id);
    CREATE INDEX IF NOT EXISTS approvals_execution_turn ON approvals(execution_turn_id);
    CREATE INDEX IF NOT EXISTS approvals_confirmation_message ON approvals(confirmation_message_id);
    CREATE INDEX IF NOT EXISTS approvals_memory_save ON approvals(owner_id,source_message_id) WHERE action='NOD_memory_save';
    CREATE TABLE IF NOT EXISTS artifacts (
      id uuid PRIMARY KEY, owner_id text NOT NULL, thread_id uuid REFERENCES threads(id), name text NOT NULL,
      mime_type text NOT NULL, size integer NOT NULL, storage_path text NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS audio_messages (
      owner_id text NOT NULL, message_id uuid NOT NULL, thread_id uuid NOT NULL REFERENCES threads(id),
      fingerprint text NOT NULL, response jsonb, created_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY(owner_id,message_id)
    );
    CREATE TABLE IF NOT EXISTS preferences (
      owner_id text PRIMARY KEY, notification_rule text NOT NULL DEFAULT '', time_zone text,
      quiet_start text NOT NULL DEFAULT '22:00', quiet_end text NOT NULL DEFAULT '08:00',
      quiet_hours_enabled boolean NOT NULL DEFAULT true, locale text,
      hour_cycle text NOT NULL DEFAULT 'auto' CHECK (hour_cycle IN ('auto','h12','h23'))
    );
    ALTER TABLE preferences ADD COLUMN IF NOT EXISTS rules text NOT NULL DEFAULT '';
    ALTER TABLE preferences ADD COLUMN IF NOT EXISTS speech_voice text;
    ALTER TABLE preferences ADD COLUMN IF NOT EXISTS speech_reply text NOT NULL DEFAULT 'auto' CHECK (speech_reply IN ('auto','voice','always','never'));
    ALTER TABLE preferences ADD COLUMN IF NOT EXISTS proactive_paused boolean NOT NULL DEFAULT true;
    ALTER TABLE preferences ALTER COLUMN proactive_paused SET DEFAULT true;
    ALTER TABLE preferences ADD COLUMN IF NOT EXISTS local_keep_out text[] NOT NULL DEFAULT '{}';
    ALTER TABLE preferences ADD COLUMN IF NOT EXISTS local_files_enabled boolean NOT NULL DEFAULT false;
    ALTER TABLE preferences ADD COLUMN IF NOT EXISTS computer_use boolean NOT NULL DEFAULT false;
    ALTER TABLE preferences ADD COLUMN IF NOT EXISTS computer_keep_out text[] NOT NULL DEFAULT '{}';
    CREATE INDEX IF NOT EXISTS messages_owner_time ON messages(owner_id,created_at);
    CREATE INDEX IF NOT EXISTS messages_thread_time ON messages(thread_id,created_at);
    DROP TABLE IF EXISTS draft_instructions;
    CREATE INDEX IF NOT EXISTS messages_turn_time ON messages(turn_id,created_at);
    CREATE INDEX IF NOT EXISTS messages_attachments ON messages USING gin (attachments jsonb_path_ops);
    CREATE INDEX IF NOT EXISTS messages_text_search ON messages USING gin (to_tsvector('english',text));
    CREATE TABLE IF NOT EXISTS agents (
      id uuid PRIMARY KEY,
      owner_id text NOT NULL,
      slug text NOT NULL,
      name text NOT NULL,
      title text NOT NULL DEFAULT '',
      instructions text NOT NULL DEFAULT '',
      avatar jsonb NOT NULL DEFAULT '{}'::jsonb,
      default_model jsonb,
      backup_models jsonb NOT NULL DEFAULT '[]'::jsonb,
      sandbox_mode text NOT NULL DEFAULT 'daytona',
      browser_profile_id uuid,
      workspace_path text,
      memory_scope text NOT NULL DEFAULT 'shared_and_self',
      allowed_tools jsonb,
      is_default boolean NOT NULL DEFAULT false,
      archived_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (owner_id, slug)
    );
    ALTER TABLE agents ADD COLUMN IF NOT EXISTS description text NOT NULL DEFAULT '';
    ALTER TABLE agents ADD COLUMN IF NOT EXISTS skills_off text[] NOT NULL DEFAULT '{}';
    CREATE INDEX IF NOT EXISTS agents_owner_active ON agents(owner_id, created_at) WHERE archived_at IS NULL;
    CREATE TABLE IF NOT EXISTS agent_channels (
      id uuid PRIMARY KEY,
      owner_id text NOT NULL,
      name text NOT NULL,
      title text NOT NULL DEFAULT '',
      instructions text NOT NULL DEFAULT '',
      lead_agent_id uuid REFERENCES agents(id) ON DELETE SET NULL,
      isolated boolean NOT NULL DEFAULT false,
      icon jsonb NOT NULL DEFAULT '{}'::jsonb,
      archived_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS agent_channels_owner_active ON agent_channels(owner_id, created_at) WHERE archived_at IS NULL;
    CREATE TABLE IF NOT EXISTS agent_channel_members (
      channel_id uuid NOT NULL REFERENCES agent_channels(id) ON DELETE CASCADE,
      agent_id uuid NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
      added_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (channel_id, agent_id)
    );
    CREATE TABLE IF NOT EXISTS mailbox_deliveries (
      id uuid PRIMARY KEY,
      owner_id text NOT NULL,
      recipient_agent_id uuid NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
      thread_id uuid NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
      sender_kind text NOT NULL CHECK (sender_kind IN ('owner','agent','system','schedule')),
      sender_agent_id uuid REFERENCES agents(id) ON DELETE SET NULL,
      channel_task_id uuid,
      text text NOT NULL,
      attachments jsonb NOT NULL DEFAULT '[]'::jsonb,
      position integer NOT NULL DEFAULT 0,
      status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','running','done','cancelled')),
      turn_id uuid REFERENCES turns(id) ON DELETE SET NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS mailbox_agent_queue ON mailbox_deliveries(owner_id, recipient_agent_id, status, position, created_at);
    ALTER TABLE mailbox_deliveries ADD COLUMN IF NOT EXISTS hops integer NOT NULL DEFAULT 0;
    ALTER TABLE mailbox_deliveries ADD COLUMN IF NOT EXISTS reply_to_delivery_id uuid;
    ALTER TABLE mailbox_deliveries ADD COLUMN IF NOT EXISTS reply_message_id uuid;
    CREATE INDEX IF NOT EXISTS mailbox_agent_handoffs ON mailbox_deliveries(owner_id, sender_agent_id, created_at) WHERE sender_kind='agent' AND reply_to_delivery_id IS NULL AND channel_task_id IS NULL;
    CREATE TABLE IF NOT EXISTS channel_tasks (
      id uuid PRIMARY KEY,
      owner_id text NOT NULL,
      channel_id uuid NOT NULL REFERENCES agent_channels(id) ON DELETE CASCADE,
      root_task_id uuid NOT NULL,
      parent_task_id uuid REFERENCES channel_tasks(id) ON DELETE CASCADE,
      owner_agent_id uuid NOT NULL,
      assignee_agent_id uuid NOT NULL,
      kind text NOT NULL CHECK (kind IN ('root','assign','transfer','reply')),
      depth integer NOT NULL DEFAULT 0,
      reply_count integer NOT NULL DEFAULT 0,
      task text NOT NULL,
      expected_result text NOT NULL DEFAULT '',
      resources text[] NOT NULL DEFAULT '{}',
      dependencies uuid[] NOT NULL DEFAULT '{}',
      status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','blocked','running','waiting','done','failed','cancelled')),
      result_text text,
      turn_id uuid REFERENCES turns(id) ON DELETE SET NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      finished_at timestamptz
    );
    CREATE INDEX IF NOT EXISTS channel_tasks_root ON channel_tasks(owner_id, root_task_id, created_at);
    CREATE INDEX IF NOT EXISTS channel_tasks_channel_status ON channel_tasks(owner_id, channel_id, status, created_at);
    ALTER TABLE channel_tasks ADD COLUMN IF NOT EXISTS dismissed_at timestamptz;
    ALTER TABLE channel_tasks DROP CONSTRAINT IF EXISTS channel_tasks_owner_agent_id_fkey;
    ALTER TABLE channel_tasks DROP CONSTRAINT IF EXISTS channel_tasks_assignee_agent_id_fkey;
    CREATE TABLE IF NOT EXISTS agentphone_events (
      owner_id text NOT NULL,
      id uuid NOT NULL,
      type text NOT NULL,
      call_id uuid,
      data jsonb NOT NULL DEFAULT '{}'::jsonb,
      turn_id uuid REFERENCES turns(id) ON DELETE SET NULL,
      received_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (owner_id, id)
    );
    CREATE TABLE IF NOT EXISTS agentphone_call_tokens (
      token_hash text PRIMARY KEY,
      owner_id text NOT NULL,
      call_id uuid NOT NULL,
      agent_id uuid NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
      thread_id uuid NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
      caller_trust text NOT NULL CHECK (caller_trust IN ('owner','stranger')),
      allowed_tools text[] NOT NULL DEFAULT '{}',
      uses integer NOT NULL DEFAULT 0,
      expires_at timestamptz NOT NULL
    );
    CREATE TABLE IF NOT EXISTS agentphone_settings (
      owner_id text PRIMARY KEY,
      owner_numbers text[] NOT NULL DEFAULT '{}',
      agent_id uuid REFERENCES agents(id) ON DELETE SET NULL,
      stranger_tools text[] NOT NULL DEFAULT '{}',
      updated_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS browser_profiles (
      id uuid PRIMARY KEY,
      owner_id text NOT NULL,
      name text NOT NULL,
      storage_path text NOT NULL,
      leased_by_turn_id uuid,
      leased_at timestamptz,
      last_synced_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS external_channel_bindings (
      id uuid PRIMARY KEY,
      owner_id text NOT NULL,
      platform text NOT NULL CHECK (platform IN ('telegram','whatsapp')),
      external_account_id text NOT NULL DEFAULT 'default',
      external_chat_id text NOT NULL,
      target_kind text NOT NULL CHECK (target_kind IN ('agent','channel')),
      target_id uuid NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (owner_id, platform, external_account_id, external_chat_id)
    );
    CREATE TABLE IF NOT EXISTS approval_bypasses (
      id uuid PRIMARY KEY,
      owner_id text NOT NULL,
      scope text NOT NULL CHECK (scope IN ('app','routine','timed','global')),
      target_id text,
      expires_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now()
    );
  `);
  await pool.query(
    `UPDATE turns SET status='cancelled',finished_at=now()
     WHERE owner_id=$1 AND source='event' AND starts_with(source_id,'activity-check:') AND status='queued'`,
    [ownerId],
  );
  await transaction(async (artifacts) => {
    await artifacts.query('LOCK TABLE artifacts IN ACCESS EXCLUSIVE MODE');
    const existing = await artifacts.query(
      "SELECT 1 FROM pg_attribute WHERE attrelid='artifacts'::regclass AND attname='expires_at' AND NOT attisdropped",
    );
    await artifacts.query(`
      ALTER TABLE artifacts ADD COLUMN IF NOT EXISTS expires_at timestamptz;
      ALTER TABLE artifacts ADD COLUMN IF NOT EXISTS deleting_at timestamptz;
      CREATE INDEX IF NOT EXISTS artifacts_cleanup ON artifacts(owner_id,COALESCE(deleting_at,expires_at),id)
        WHERE expires_at IS NOT NULL OR deleting_at IS NOT NULL;
    `);
    if (!existing.rowCount)
      await artifacts.query(
        `UPDATE artifacts a SET expires_at=clock_timestamp()+interval '24 hours'
         WHERE a.owner_id=$1 AND a.thread_id IS NULL
         AND NOT EXISTS (SELECT 1 FROM messages m WHERE m.owner_id=$1
           AND m.attachments @> jsonb_build_array(jsonb_build_object('id',a.id::text)))`,
        [ownerId],
      );
  }, pool);
}
