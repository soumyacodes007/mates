import type { Sources } from './app.contract.d.ts';

type Store = Parameters<Sources['liveHome']>[1];
type Json = Record<string, unknown>;

interface ApiMessage {
  id: string;
  role: 'user' | 'assistant';
  senderKind?: string;
  senderAgentId?: string | null;
  text: string;
  displayText?: string;
  createdAt: string;
  attachments?: { name: string }[];
  presentation?: unknown;
  answerChoices?: {
    multiple: boolean;
    options: { id: string; label: string; description?: string }[];
  };
  answerChoicesPending?: boolean;
  approval?: {
    id: string;
    state: string;
    title: string;
    app: string;
    decline?: string;
    failure?: string;
    fields?: { label: string; value: string }[];
    body?: string;
    bodyCut?: boolean;
  };
}

interface ApiAgent {
  id: string;
  name: string;
  title: string;
  isDefault: boolean;
  avatar?: { species?: string };
  latest?: { text: string; at: string; failed?: boolean };
}

interface ApiState {
  threadId: string;
  messages: ApiMessage[];
  hasEarlierMessages?: boolean;
  turns: { id: string; status: string }[];
  verificationRequests?: { id: string; kind: 'otp' | 'payment' }[];
}

interface ApiPage {
  messages: ApiMessage[];
  verificationRequests?: ApiState['verificationRequests'];
  working?: boolean;
  hasMore?: boolean;
  questionId?: string | null;
}

interface ApiSchedule {
  id: string;
  title: string;
  cron: string | null;
  timeZone?: string;
  enabled: boolean;
  revision: number;
  nextRun: string | null;
  runAt: string | null;
  lastRun: { status: string; createdAt: string; error: string | null } | null;
  activeRun: { status: string } | null;
}

interface ApiTask {
  id: string;
  title: string;
  now: string;
  status: string;
  question: string | null;
  updatedAt: string;
}

const refusedToken = 'Your server didn’t accept this token. Enter the current one.';

class ServerError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

const timeout = 20_000;
const local = new Set(['localhost', '127.0.0.1', '[::1]']);

export function serverOrigin(input: string) {
  const typed = input.trim();
  if (!typed) throw new Error('Enter your server address.');
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(typed) ? typed : `https://${typed}`);
  } catch {
    throw new Error('This isn’t a web address. Use one like https://mates.example.com.');
  }
  if (url.username || url.password)
    throw new Error('Leave any name or password out of the address.');
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local.has(url.hostname)))
    throw new Error('The address must start with https:// so your token stays private.');
  return url.origin;
}

async function request(origin: string, token: string, path: string, method = 'GET', body?: Json) {
  let response: Response;
  try {
    response = await fetch(`${origin}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
      exactTimeout: timeout,
    });
  } catch {
    throw new ServerError(
      method === 'GET'
        ? 'Can’t reach your server. Check that it’s running and that this phone is online.'
        : 'No answer from your server. It may have received this, so check before you try again.',
      0,
    );
  }
  const text = await response.text();
  let parsed: unknown = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = null;
  }
  if (!response.ok) {
    const reason = (parsed as { error?: unknown } | null)?.error;
    throw new ServerError(
      response.status === 401
        ? refusedToken
        : typeof reason === 'string' && reason
          ? reason
          : `Your server answered with error ${response.status}.`,
      response.status,
    );
  }
  if (text && parsed === null)
    throw new ServerError('This address isn’t a Mates server.', response.status);
  return parsed;
}

async function call<T>(store: Store, path: string, method = 'GET', body?: Json) {
  const origin = store.get('server');
  const token = store.get('token');
  if (!origin || !token) throw new ServerError('This phone isn’t connected to a server.', 401);
  return (await request(origin, token, path, method, body)) as T;
}

const reason = (cause: unknown) =>
  cause instanceof Error ? cause.message : 'Something went wrong.';
const done = { ok: true, error: '' };
const reply = async (work: () => Promise<unknown>) => {
  try {
    await work();
    return done;
  } catch (cause) {
    return { ok: false, error: reason(cause) };
  }
};

const kept = new Map<string, unknown>();
const attempts = new Map<string, { text: string; id: string }>();
const forget = () => {
  kept.clear();
  attempts.clear();
};
const settle = (id: string, arrived: { id: string }[]) => {
  const attempt = attempts.get(id);
  if (attempt && arrived.some((item) => item.id === attempt.id)) attempts.delete(id);
};
const refused = (cause: unknown) =>
  cause instanceof ServerError && cause.status >= 400 && cause.status < 500;

async function latest<T extends { error: string }>(
  store: Store,
  name: string,
  empty: T,
  load: () => Promise<T>,
): Promise<T> {
  const key = `${store.get('server')} ${name}`;
  try {
    const value = await load();
    kept.set(key, value);
    return value;
  } catch (cause) {
    const unreachable = cause instanceof ServerError && (cause.status === 0 || cause.status >= 500);
    const previous = unreachable ? (kept.get(key) as T | undefined) : undefined;
    return { ...(previous ?? empty), error: reason(cause) };
  }
}

const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();
function dayName(date: Date, now = new Date()) {
  if (sameDay(date, now)) return 'Today';
  const other = new Date(now);
  other.setDate(now.getDate() - 1);
  if (sameDay(date, other)) return 'Yesterday';
  other.setDate(now.getDate() + 1);
  if (sameDay(date, other)) return 'Tomorrow';
  return date.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
}
const clock = (date: Date) =>
  date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
const moment = (value: string) => {
  const date = new Date(value);
  return `${dayName(date)}, ${clock(date)}`;
};
const short = (value: string) => {
  const date = new Date(value);
  return sameDay(date, new Date()) ? clock(date) : dayName(date);
};
const dollars = (value: number) => `$${value.toFixed(2)}`;
const site = (origin: string) => origin.replace(/^https?:\/\//, '');

const approvalStates: Record<string, string> = {
  pending: 'Needs your OK',
  working: 'Working',
  done: 'Done',
  declined: 'Declined',
  expired: 'Expired',
  uncertain: 'May have run',
};

const plainLine = (text: string) =>
  text
    .split(/(```[^`\n]+```|``[^`\n]+``|`[^`\n]+`)/)
    .map((part, index) =>
      index % 2
        ? part.replace(/^`+|`+$/g, '')
        : part
            .replace(/!?\[([^\]\n]+)\]\((\S+?)\)/g, '$1 ($2)')
            .replace(/(^|[^\w*/])(\*\*|__)(?=\S)(.+?)\2(?![\w*]|\.\w)/gm, '$1$3'),
    )
    .join('');

const readable = (markdown: string) =>
  markdown
    .split(/(^```[^`\n]*\n[\s\S]*?\n```[ \t]*$)/m)
    .map((part, index) =>
      index % 2
        ? part.replace(/^```[^\n]*\n/, '').replace(/\n```[ \t]*$/, '')
        : plainLine(part.replace(/^#{1,6}\s+/gm, '').replace(/^([ \t]*)[-*+][ \t]+/gm, '$1• ')),
    )
    .join('');

const fromOwner = (message: ApiMessage) =>
  message.role === 'user' && (message.senderKind ?? 'owner') === 'owner';

function bodyOf(message: ApiMessage) {
  const shown = (message.displayText ?? message.text).trim();
  const text = fromOwner(message) ? shown : readable(shown);
  const files = (message.attachments ?? []).map((file) => `📎 ${file.name}`).join('\n');
  const body = [text, files].filter(Boolean).join('\n\n');
  return body || (message.presentation ? 'Open Mates on the web to see this.' : '');
}

const blank = {
  who: '',
  approval: '',
  state: '',
  app: '',
  fields: [],
  options: [],
  decline: '',
  accept: '',
  failure: '',
};

function rowsOf(
  messages: ApiMessage[],
  { agents = [], earlier = false }: { agents?: ApiAgent[]; earlier?: boolean } = {},
) {
  const rows: Awaited<ReturnType<Sources['liveThread']>>['rows'] = [];
  let day = '';
  if (earlier)
    rows.push({
      ...blank,
      id: 'earlier',
      kind: 'day',
      body: 'Open Mates on the web to see earlier messages.',
    });
  for (const message of messages) {
    const at = new Date(message.createdAt);
    if (dayName(at) !== day) {
      day = dayName(at);
      rows.push({
        ...blank,
        id: `day-${message.id}`,
        kind: 'day',
        body: `${day} ${clock(at)}`,
      });
    }
    const body = bodyOf(message);
    const approval = message.approval;
    if (body && !(approval && approval.title === body))
      rows.push({
        ...blank,
        id: message.id,
        kind: fromOwner(message) ? 'mine' : 'agent',
        who: agents.find((agent) => agent.id === message.senderAgentId)?.name ?? '',
        body,
      });
    if (approval)
      rows.push({
        ...blank,
        id: `ok-${message.id}`,
        kind: 'approval',
        body: approval.title,
        approval: approval.id,
        app: approval.app,
        state: approval.state,
        fields: [
          ...(approval.fields ?? []),
          ...(approval.body
            ? [
                {
                  label: 'Text',
                  value: approval.bodyCut
                    ? `${approval.body}…\n(Shortened. Open Mates on the web to read all of it.)`
                    : approval.body,
                },
              ]
            : []),
        ].map((field, index) => ({ id: `${index}`, ...field })),
        decline: approval.decline ?? (/^cancel\b/i.test(approval.title) ? 'No' : 'Cancel'),
        accept: approval.title.split(' ')[0] || 'Approve',
        failure:
          approval.failure ??
          (approval.state === 'uncertain'
            ? 'Mates won’t run this again. Check the app before you ask again.'
            : (approvalStates[approval.state] ?? '')),
      });
    if (message.answerChoices && message.answerChoicesPending)
      rows.push({
        ...blank,
        id: `pick-${message.id}`,
        kind: message.answerChoices.multiple ? 'choices' : 'choice',
        body: '',
        options: message.answerChoices.options.map((option) => ({
          id: option.id,
          label: option.label,
          detail: option.description ?? '',
        })),
      });
  }
  return rows;
}

const messageId = (row: string) => row.replace(/^(ok|pick)-/, '');

const weekdays = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export function cronLabel(cron: string | null) {
  const match = /^(\d{1,2}) (\d{1,2}) (\*|\d{1,2}) \* (\*|1-5|0,6|6,0|\d)$/.exec(cron ?? '');
  if (!match) return cron ? 'Custom schedule' : 'Once';
  const [, minute, hour, date, day] = match as unknown as string[];
  const at = clock(new Date(2026, 0, 1, Number(hour), Number(minute)));
  if (date !== '*') return day === '*' ? `Day ${date} of each month at ${at}` : 'Custom schedule';
  if (day === '*') return `Every day at ${at}`;
  if (day === '1-5') return `Weekdays at ${at}`;
  if (day.includes(',')) return `Weekends at ${at}`;
  return `${weekdays[Number(day) % 7]}s at ${at}`;
}

function zoneLabel(schedule: ApiSchedule) {
  if (!schedule.cron || !schedule.timeZone) return '';
  return schedule.timeZone === new Intl.DateTimeFormat('en-US').resolvedOptions().timeZone
    ? ''
    : ` (${schedule.timeZone.replace(/_/g, ' ')} time)`;
}

const taskStates: Record<string, string> = {
  queued: 'Queued',
  working: 'Working',
  needs_you: 'Needs you',
  waiting: 'Waiting',
  scheduled: 'Scheduled',
  failed: 'Failed',
  done: 'Done',
  cancelled: 'Stopped',
};
const openTasks = new Set(['queued', 'working', 'needs_you', 'waiting', 'scheduled']);

interface ApiAttention {
  kind: 'approval' | 'question' | 'credentials';
  agentId: string | null;
  channelId: string | null;
  title: string;
}

interface ApiChannel {
  id: string;
  name: string;
  title: string;
  memberAgentIds: string[];
}

const channelPrefix = 'channel:';
const targetOf = (id: string) =>
  id.startsWith(channelPrefix) ? { channelId: id.slice(channelPrefix.length) } : { agentId: id };

const needsYou = (state: ApiState) =>
  Boolean(state.verificationRequests?.length) ||
  state.messages.some(
    (message) => message.approval?.state === 'pending' || message.answerChoicesPending,
  );

export const liveSources: Pick<
  Sources,
  | 'liveConnect'
  | 'liveSignOut'
  | 'liveHome'
  | 'liveThread'
  | 'liveSend'
  | 'liveApprove'
  | 'liveChoose'
  | 'liveCode'
  | 'liveStop'
  | 'liveScheduled'
  | 'liveToggle'
  | 'liveRun'
  | 'liveStopTask'
  | 'liveVault'
  | 'liveUsage'
  | 'loadWidget'
> = {
  liveConnect: ([address, token], store) =>
    reply(async () => {
      const origin = serverOrigin(address);
      const key = token.trim();
      if (!key) throw new Error('Enter your server token.');
      const session = (await request(origin, key, '/api/session')) as {
        user?: unknown;
      } | null;
      if (!session?.user) throw new Error('This address isn’t a Mates server.');
      forget();
      store.set('server', origin);
      store.set('token', key);
    }),
  liveSignOut: (_args, store) => {
    forget();
    store.forget('token');
    store.forget('server');
    return done;
  },
  liveHome: async (_args, store) => {
    const server = site(store.get('server') ?? '');
    const empty = { server, error: '', signedOut: false, chats: [] };
    const home = await latest(store, 'home', empty, async () => {
      const [{ agents }, state, { channels }, { items }] = await Promise.all([
        call<{ agents: ApiAgent[] }>(store, '/api/agents'),
        call<ApiState>(store, '/api/state'),
        call<{ channels: ApiChannel[] }>(store, '/api/agent-channels'),
        call<{ items: ApiAttention[] }>(store, '/api/attention'),
      ]);
      return {
        server,
        error: '',
        signedOut: false,
        chats: [
          ...agents.map((agent) => {
            const own = agent.isDefault ? state.messages.at(-1) : undefined;
            const at = own?.createdAt ?? agent.latest?.at;
            const preview = own ? bodyOf(own) : readable(agent.latest?.text ?? '');
            return {
              id: agent.id,
              name: agent.name,
              time: at ? short(at) : '',
              preview: preview.split('\n')[0] || agent.title || 'No messages yet',
              needsYou:
                (agent.isDefault && needsYou(state)) ||
                items.some((item) => !item.channelId && item.agentId === agent.id),
            };
          }),
          ...channels.map((channel) => ({
            id: `${channelPrefix}${channel.id}`,
            name: channel.name,
            time: '',
            preview:
              channel.title ||
              channel.memberAgentIds
                .flatMap((id) => agents.find((agent) => agent.id === id)?.name ?? [])
                .join(', '),
            needsYou: items.some((item) => item.channelId === channel.id),
          })),
        ],
      };
    });
    return { ...home, signedOut: home.error === refusedToken };
  },
  liveThread: ([id], store) =>
    latest(
      store,
      `thread ${id}`,
      { id, name: '', thread: '', error: '', working: false, code: '', codeKind: '', rows: [] },
      async () => {
        const { channelId } = targetOf(id);
        const [{ agents }, { channels }] = await Promise.all([
          call<{ agents: ApiAgent[] }>(store, '/api/agents'),
          channelId
            ? call<{ channels: ApiChannel[] }>(store, '/api/agent-channels')
            : { channels: [] },
        ]);
        const agent = agents.find((item) => item.id === id);
        const channel = channels.find((item) => item.id === channelId);
        if (channelId && !channel) throw new Error('This channel was removed.');
        if (!channelId && !agent) throw new Error('This agent was removed.');
        const name = channel?.name ?? agent!.name;
        if (agent?.isDefault) {
          const state = await call<ApiState>(store, '/api/state');
          settle(id, state.messages);
          const code = state.verificationRequests?.[0];
          return {
            id,
            name,
            thread: state.threadId,
            error: '',
            working: state.turns.some(
              (turn) => turn.status === 'running' || turn.status === 'queued',
            ),
            code: code?.id ?? '',
            codeKind: code?.kind ?? '',
            rows: rowsOf(state.messages, {
              agents: agents.filter((item) => item.id !== id),
              earlier: state.hasEarlierMessages,
            }),
          };
        }
        const scope = channelId ? 'channelId' : 'agentId';
        const [page, { queue }] = await Promise.all([
          call<ApiPage>(store, `/api/messages?${scope}=${encodeURIComponent(channelId ?? id)}`),
          channelId
            ? { queue: [] }
            : call<{
                queue: { id: string; status: string; senderKind: string; text: string }[];
              }>(store, `/api/agents/${encodeURIComponent(id)}/queue`),
        ]);
        settle(id, [...page.messages, ...queue]);
        const code = page.verificationRequests?.[0];
        return {
          id,
          name,
          thread: '',
          error: '',
          working: Boolean(page.working) || queue.length > 0,
          code: code?.id ?? '',
          codeKind: code?.kind ?? '',
          rows: [
            ...rowsOf(page.messages, {
              agents: agents.filter((item) => item.id !== id),
              earlier: page.hasMore,
            }),
            ...queue
              .filter((item) => item.status === 'queued' && item.senderKind === 'owner')
              .map((item) => ({ ...blank, id: item.id, kind: 'queued', body: item.text })),
          ],
        };
      },
    ),
  liveSend: ([id, thread, text], store) =>
    reply(async () => {
      const previous = attempts.get(id);
      const attempt = previous?.text === text ? previous : { text, id: crypto.randomUUID() };
      attempts.set(id, attempt);
      const { channelId } = targetOf(id);
      const message = { text, clientMessageId: attempt.id };
      const queue = `/api/agents/${encodeURIComponent(id)}/queue`;
      const page = `/api/messages?${channelId ? 'channelId' : 'agentId'}=${encodeURIComponent(channelId ?? id)}`;
      const arrived = async () => {
        const { messages } = await call<ApiPage>(store, thread ? '/api/state' : page);
        const waiting =
          thread || channelId ? [] : (await call<{ queue: { id: string }[] }>(store, queue)).queue;
        return [...messages, ...waiting].some((item) => item.id === attempt.id);
      };
      try {
        if (thread) await call(store, '/api/messages', 'POST', { ...message, threadId: thread });
        else if (channelId) {
          const { questionId } = await call<ApiPage>(store, page);
          await call(store, '/api/messages', 'POST', {
            ...message,
            channelId,
            ...(questionId ? { replyToMessageId: questionId } : {}),
          });
        } else await call(store, queue, 'POST', message);
        attempts.delete(id);
      } catch (cause) {
        if (refused(cause)) attempts.delete(id);
        else if (await arrived().catch(() => false)) {
          attempts.delete(id);
          return;
        }
        throw cause;
      }
    }),
  liveApprove: ([id, thread, row, approvalId, approved, label], store) =>
    reply(() =>
      call(store, '/api/messages', 'POST', {
        text: label,
        replyToMessageId: messageId(row),
        approvalAnswer: { approvalId, approved },
        clientMessageId: crypto.randomUUID(),
        ...(thread ? { threadId: thread } : targetOf(id)),
      }),
    ),
  liveChoose: ([id, thread, row, choiceIds, label], store) =>
    reply(() =>
      call(store, '/api/messages', 'POST', {
        text: label,
        replyToMessageId: messageId(row),
        questionAnswer: { choiceIds },
        clientMessageId: crypto.randomUUID(),
        ...(thread ? { threadId: thread } : targetOf(id)),
      }),
    ),
  liveCode: ([id, thread, requestId, code], store) =>
    reply(async () => {
      const digits = code.replace(/\s/g, '');
      if (!/^\d{3,8}$/.test(digits)) throw new Error('Enter only the digits of the code.');
      const result = await call<{ verificationStatus?: string }>(store, '/api/messages', 'POST', {
        text: digits,
        ...(thread ? { threadId: thread } : targetOf(id)),
        verificationRequestId: requestId,
        clientMessageId: crypto.randomUUID(),
      });
      if (result.verificationStatus === 'unavailable')
        throw new Error(
          'The result could not be confirmed. Check the sign-in or payment before trying again.',
        );
    }),
  liveStop: ([id, thread], store) =>
    reply(async () => {
      const { channelId } = targetOf(id);
      if (!channelId)
        return call(
          store,
          thread ? '/api/thread/stop' : `/api/agents/${encodeURIComponent(id)}/stop`,
          'POST',
        );
      const path = `/api/agent-channels/${encodeURIComponent(channelId)}/tasks`;
      const { tasks } = await call<{
        tasks: { id: string; kind: string; status: string }[];
      }>(store, path);
      for (const task of tasks)
        if (
          task.kind === 'root' &&
          ['queued', 'blocked', 'running', 'waiting'].includes(task.status)
        )
          await call(store, `${path}/${task.id}/cancel`, 'POST');
    }),
  liveScheduled: (_args, store) =>
    latest(store, 'scheduled', { error: '', routines: [], tasks: [] }, async () => {
      const [schedules, tasks] = await Promise.all([
        call<ApiSchedule[]>(store, '/api/schedules'),
        call<ApiTask[]>(store, '/api/tasks'),
      ]);
      return {
        error: '',
        routines: schedules.map((item) => ({
          id: item.id,
          name: item.title,
          schedule: `${cronLabel(item.cron)}${zoneLabel(item)}`,
          status: item.activeRun
            ? 'Running now'
            : !item.enabled
              ? 'Paused'
              : item.lastRun?.status === 'failed'
                ? `Failed ${moment(item.lastRun.createdAt)}`
                : item.nextRun
                  ? `Next: ${moment(item.nextRun)}`
                  : 'No run planned',
          warn: item.enabled && !item.activeRun && item.lastRun?.status === 'failed',
          on: item.enabled,
          revision: item.revision,
          running: Boolean(item.activeRun),
        })),
        tasks: tasks.slice(0, 30).map((task) => ({
          id: task.id,
          name: task.title,
          status: `${taskStates[task.status] ?? task.status} · ${moment(task.updatedAt)}`,
          detail: task.question ?? task.now ?? '',
          warn: task.status === 'needs_you' || task.status === 'failed',
          open: openTasks.has(task.status),
        })),
      };
    }),
  liveToggle: ([id, revision, enabled], store) =>
    reply(() =>
      call(store, `/api/schedules/${encodeURIComponent(id)}`, 'PATCH', {
        enabled,
        expectedRevision: revision,
      }),
    ),
  liveRun: ([id, revision], store) =>
    reply(() =>
      call(store, `/api/schedules/${encodeURIComponent(id)}/run`, 'POST', {
        requestId: crypto.randomUUID(),
        expectedRevision: revision,
      }),
    ),
  liveStopTask: ([id], store) =>
    reply(() => call(store, `/api/tasks/${encodeURIComponent(id)}/stop`, 'POST')),
  liveVault: (_args, store) =>
    latest(store, 'vault', { error: '', logins: [], cards: [], sessions: [] }, async () => {
      const [entries, sessions] = await Promise.all([
        call<
          (
            | {
                kind: 'login';
                id: string;
                label: string;
                origin: string;
                username: string;
              }
            | {
                kind: 'card';
                id: string;
                label: string;
                brand: string;
                last4: string;
                expiryMonth: number;
                expiryYear: number;
              }
          )[]
        >(store, '/api/vault'),
        call<
          {
            id: string;
            label: string;
            origin: string;
            state: string;
            checkedAt?: string;
          }[]
        >(store, '/api/vault/sessions'),
      ]);
      return {
        error: '',
        logins: entries.flatMap((entry) =>
          entry.kind === 'login'
            ? [
                {
                  id: entry.id,
                  title: entry.label || site(entry.origin),
                  detail: entry.username,
                },
              ]
            : [],
        ),
        cards: entries.flatMap((entry) =>
          entry.kind === 'card'
            ? [
                {
                  id: entry.id,
                  title: `${entry.label || entry.brand} •••• ${entry.last4}`,
                  detail: `Expires ${String(entry.expiryMonth).padStart(2, '0')}/${String(entry.expiryYear).slice(-2)}`,
                },
              ]
            : [],
        ),
        sessions: sessions.map((item) => ({
          id: item.id,
          title: item.label || site(item.origin),
          detail:
            item.state === 'needs_sign_in'
              ? 'Sign in again on the web'
              : item.checkedAt
                ? `Signed in · checked ${moment(item.checkedAt)}`
                : 'Signed in',
        })),
      };
    }),
  loadWidget: async ([now], store) => {
    const blank = {
      ready: false,
      needs: '',
      next: 'Open Mates to connect to your server',
      working: 0,
      spent: '',
      limit: '',
    };
    if (!store.has('token')) return [{ date: now, props: blank }];
    try {
      const [state, schedules, tasks, { items }, trust] = await Promise.all([
        call<ApiState>(store, '/api/state'),
        call<ApiSchedule[]>(store, '/api/schedules'),
        call<ApiTask[]>(store, '/api/tasks'),
        call<{ items: ApiAttention[] }>(store, '/api/attention'),
        call<{
          month: { spentUsd: number };
          limit: { monthlyUsd: number } | null;
        }>(store, '/api/trust'),
      ]);
      const approval = state.messages.find(
        (message) => message.approval?.state === 'pending',
      )?.approval;
      const task = tasks.find((item) => item.status === 'needs_you');
      const code = state.verificationRequests?.[0];
      const next = schedules
        .flatMap((item) =>
          item.enabled && item.nextRun ? [{ title: item.title, at: item.nextRun }] : [],
        )
        .sort((a, b) => Date.parse(a.at) - Date.parse(b.at))[0];
      const limit = trust.limit?.monthlyUsd ?? 0;
      return [
        {
          date: now,
          props: {
            ready: true,
            needs:
              approval?.title ??
              (code
                ? 'A code is needed'
                : (task?.question ?? task?.title ?? items[0]?.title ?? '')),
            next: next ? `${moment(next.at)} · ${next.title}` : 'Nothing scheduled',
            working: tasks.filter((item) => item.status === 'working').length,
            spent: dollars(trust.month.spentUsd),
            limit: limit > 0 ? `of ${dollars(limit)}` : 'No limit',
          },
        },
      ];
    } catch (cause) {
      return [{ date: now, props: { ...blank, next: reason(cause) } }];
    }
  },
  liveUsage: (_args, store) => {
    const empty = { error: '', total: '', used: 0, limit: '', plan: '', entries: [] };
    return latest(store, 'usage', empty, async () => {
      const view = await call<{
        month: { spentUsd: number; planUsd: number; unpriced: boolean };
        limit: { monthlyUsd: number } | null;
        entries: {
          id: string;
          title: string;
          at: string;
          costUsd: number | null;
          error: string | null;
        }[];
      }>(store, '/api/trust');
      const limit = view.limit?.monthlyUsd ?? 0;
      return {
        error: '',
        total: dollars(view.month.spentUsd),
        used: limit > 0 ? Math.min(1, view.month.spentUsd / limit) : 0,
        limit: limit > 0 ? `${dollars(limit)} monthly limit` : 'No monthly limit',
        plan: [
          view.month.planUsd > 0 ? `${dollars(view.month.planUsd)} covered by your plan.` : '',
          view.month.unpriced
            ? 'Some work has no price in Mates, so the total can be lower than your bill.'
            : '',
        ]
          .filter(Boolean)
          .join(' '),
        entries: view.entries.slice(0, 30).map((entry) => ({
          id: entry.id,
          title: entry.title,
          detail: entry.error ? `${moment(entry.at)} · Failed` : moment(entry.at),
          amount: entry.costUsd === null ? '' : dollars(entry.costUsd),
        })),
      };
    });
  },
};
