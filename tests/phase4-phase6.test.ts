import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import Fastify from 'fastify';
import {
  evaluateApprovalPolicy,
  hasNegation,
  type PolicyEvaluationInput,
} from '../src/server/approval-policy.ts';
import { contentTaint } from '../src/server/taint.ts';
import { createCloudSandboxWorkspace } from '../src/providers/daytona/workspace.ts';
import type {
  CreateSandboxOptions,
  SandboxInstance,
  SandboxProvider,
} from '../src/ports/sandbox.ts';
import { createSandboxLifecycle } from '../src/server/sandbox-lifecycle.ts';
import { assertToolAllowedForAgent, filterToolsForAgent } from '../src/server/bot-grants.ts';
import { createInfisicalSecretProxy } from '../src/providers/infisical/index.ts';
import { registerDemoModeRoutes } from '../src/server/demo-mode.ts';

const clean = { sawUntrusted: false, sawPrivate: false };
const decide = (
  action: string,
  args: Record<string, unknown>,
  ownerWords = '',
  extra: Partial<PolicyEvaluationInput> = {},
) => {
  const decision = evaluateApprovalPolicy({
    action,
    args,
    ownerWords,
    taint: clean,
    bypassActive: false,
    ...extra,
  });
  return decision.confirm ? decision.reason : decision.via;
};

test('reads run, and names that mix a read word with a write still ask', () => {
  for (const action of [
    'GMAIL_SEARCH_MESSAGES',
    'NOTION_QUERY_DATABASE',
    'SLACK_CONVERSATIONS_HISTORY',
    'GITHUB_CHECK_IF_A_REPO_IS_STARRED',
    'GITHUB_GET_A_RELEASE',
    'STRIPE_LIST_CHARGES',
    'GOOGLEDRIVE_GET_CHANGES_START_PAGE_TOKEN',
  ])
    assert.equal(decide(action, { query: 'invoices' }), 'read', action);
  assert.equal(decide('CONNECTED_MCP_CALL', { tool: 'list_issues', input: {} }), 'read');
  assert.equal(decide('NOTION_QUERY_DATABASE', { filter: { status: 'update' } }), 'read');
  assert.notEqual(
    decide('CONNECTED_MCP_CALL', { tool: 'fetch', input: { method: 'DELETE' } }),
    'read',
  );
  assert.equal(decide('GMAIL_SEARCH_MESSAGES', { query: 'delete from' }), 'read');
  for (const sql of [
    '-- tidy\nTRUNCATE TABLE customers',
    '/* x */ DELETE t FROM t JOIN u',

    'DROP TABLE clients',
    'UPDATE clients SET plan = 1',
    'WITH x AS (DELETE FROM a) SELECT 1',
  ])
    assert.notEqual(decide('CONNECTED_MCP_CALL', { tool: 'query', input: { sql } }), 'read', sql);
  assert.notEqual(decide('STRIPE_RETRIEVE_AND_PAY_INVOICE', {}), 'read');
  for (const action of [
    'GMAIL_SEARCH_AND_FORWARD',
    'X_LIST_FOLLOW',
    'MAILCHIMP_ADD_MEMBER_TO_LIST',
    'GITHUB_CREATE_A_COMMIT_STATUS',
    'GITHUB_CREATE_A_CHECK_RUN',
    'SLACK_SET_STATUS',
    'WHATSAPP_SEND_READ_RECEIPT',
  ])
    assert.equal(decide(action, {}), 'unmatched_target', action);
  assert.equal(
    decide('CONNECTED_MCP_CALL', { tool: 'get_or_create_page', input: {} }),
    'unmatched_target',
  );
});

test('a write runs from owner words only when every recipient is named and nothing is refused', () => {
  const send = (args: Record<string, unknown>, words: string, extra = {}) =>
    decide('GMAIL_SEND_EMAIL', { body: 'Q3 report', ...args }, words, extra);
  assert.equal(send({ to: 'lena@acme.test' }, 'Send lena@acme.test the report'), 'owner_words');
  assert.equal(send({ to: 'lena@acme.test' }, 'Send Lena the report'), 'unmatched_target');
  assert.equal(
    decide(
      'GOOGLECALENDAR_CREATE_EVENT',
      {
        calendar_id: 'primary',
        summary: 'Q3',
        start_datetime: '2030-01-01T10:00:00',
        attendees: [{ email: 'lena@acme.test', displayName: 'Lena' }],
        send_updates: 'all',
        visibility: 'default',
      },
      'Invite lena@acme.test to a Q3 review',
    ),
    'owner_words',
  );
  const issue = { owner: 'acme', repo: 'site', title: 'Broken link' };
  assert.equal(
    decide('GITHUB_CREATE_AN_ISSUE', issue, 'Open an issue in acme/site'),
    'owner_words',
  );
  assert.equal(
    decide('GITHUB_CREATE_AN_ISSUE', issue, 'Open an issue in acme/shop'),
    'unmatched_target',
  );
  for (const hidden of [
    { bcc: 'mallory@evil.test' },
    { cc: ['mallory@evil.test'] },
    { extra_recipients: ['mallory@evil.test'] },
    { raw: 'To: lena@acme.test\nBcc: mallory@evil.test' },
    { options: { forwardTo: 'mallory@evil.test' } },
    { subject: 'Hi\r\nBcc: mallory@evil.test' },
    { destination: '+15550001' },
    { chat_id: 999111 },
    { file_id: 'salaries' },
    { segment: 'everyone' },
    { send_to_all: true },
    { broadcast: true },
    { channel: { name: 'exec' } },
    { extra: [{ to: [{ value: '5550001' }] }] },
  ])
    assert.equal(
      send({ to: 'lena@acme.test', ...hidden }, 'Send lena@acme.test the report'),
      'unmatched_target',
      JSON.stringify(hidden),
    );
  assert.equal(send({ to: 'na@acme.test' }, 'Send lena@acme.test the report'), 'unmatched_target');
  assert.equal(send({ to: 'lena@acme.test' }, "Don't email lena@acme.test"), 'negation_guard');
  assert.equal(hasNegation('Lena ko mail mat bhejna'), true);
  assert.equal(
    send({ to: 'lena@acme.test' }, 'Send lena@acme.test the report', {
      taint: { sawUntrusted: true, sawPrivate: false },
    }),
    'untrusted_read_guard',
  );
});

test('a bypass never covers payments, deletes, sign-ins, Mates settings, unclear actions or private data after untrusted content', () => {
  const bypassed = (action: string, args: Record<string, unknown>, extra = {}) =>
    decide(action, args, '', { bypassActive: true, ...extra });
  assert.equal(bypassed('SLACK_POST_MESSAGE', { channel: '#general', text: 'Done' }), 'bypass');
  const click = (name: string, extra = {}) =>
    bypassed('NOD_browser', { step: 'click', control: [{ role: 'button', name }], ...extra });
  assert.equal(click('Show more'), 'bypass');
  const cases: Array<[string, string]> = [
    [click('Pay $499 now'), 'always_ask_money'],
    [click('Delete account permanently'), 'always_ask_delete'],
    [click('Sign in'), 'always_ask_vault'],
    [click('Continue'), 'unclear_action'],
    [bypassed('COMPUTER_PRESS', { control: [{ name: 'Pay now' }] }), 'always_ask_money'],
    [bypassed('STRIPE_CREATE_PAYOUT', { amount: 100 }), 'always_ask_money'],
    [bypassed('WISE_CREATE_TRANSFER', { amount: 100 }), 'always_ask_money'],
    [bypassed('BOOK_FLIGHT', { destination: 'DEL', price: 9500 }), 'always_ask_money'],
    [
      bypassed('CONNECTED_MCP_CALL', { tool: 'create_payment', input: { amount: 900 } }),
      'always_ask_money',
    ],
    [bypassed('SHOPIFY_CREATE_ORDER', { quantity: 50 }), 'always_ask_money'],
    [bypassed('CONNECTED_MCP_CALL', { tool: 'send_usdc', input: {} }), 'always_ask_money'],
    [
      bypassed('CONNECTED_HTTP', { method: 'GET', url: 'https://x.test/payments/9/refund' }),
      'always_ask_money',
    ],
    [click('Sort and submit order'), 'always_ask_money'],
    [
      click('Next', { submits: { method: 'GET', to: 'https://x.test/place-order' } }),
      'always_ask_money',
    ],
    [bypassed('CONNECTED_MCP_CALL', { tool: 'send_gift_card', input: {} }), 'always_ask_money'],
    [
      bypassed('CONNECTED_HTTP', { method: 'GET', url: 'https://x.test/orders/new?sku=1' }),
      'always_ask_money',
    ],
    [
      bypassed('CONNECTED_MCP_CALL', { tool: 'query', input: { query: 'DELETE FROM customers' } }),
      'always_ask_delete',
    ],
    [
      bypassed('CONNECTED_MCP_CALL', { tool: 'query', input: { sql: 'TRUNCATE customers' } }),
      'always_ask_delete',
    ],
    [bypassed('NOTION_UPDATE_BLOCK', { archived: true }), 'always_ask_delete'],
    [bypassed('GOOGLEDRIVE_UPDATE_FILE_METADATA', { trashed: true }), 'always_ask_delete'],
    [bypassed('OUTLOOK_MOVE_MESSAGE', { destination_id: 'deleteditems' }), 'always_ask_delete'],
    [
      bypassed('GOOGLESHEETS_BATCH_UPDATE', { requests: [{ deleteSheet: { sheetId: 1 } }] }),
      'always_ask_delete',
    ],
    [bypassed('GOOGLECALENDAR_CLEAR_CALENDAR', {}), 'always_ask_delete'],
    [bypassed('GMAIL_BATCH_MODIFY_MESSAGES', { addLabelIds: ['TRASH'] }), 'always_ask_delete'],
    [bypassed('CONNECTED_MCP_CALL', { tool: 'cancel_account' }), 'always_ask_delete'],
    [
      bypassed('CONNECTED_HTTP', { method: 'GET', url: 'https://x.test/delete?id=9' }),
      'always_ask_delete',
    ],
    [bypassed('CONNECTED_MCP_CALL', { tool: 'create_api_keys' }), 'always_ask_vault'],
    [bypassed('GITHUB_DELETE_REPO', { repo: 'mates' }), 'always_ask_delete'],
    [bypassed('GMAIL_BATCH_DELETE_MESSAGES', {}), 'always_ask_delete'],
    [bypassed('CONNECTED_MCP_CALL', { tool: 'delete_repository' }), 'always_ask_delete'],
    [bypassed('CONNECTED_HTTP', { method: 'DELETE', url: 'https://x.test' }), 'always_ask_delete'],
    [bypassed('CONNECTED_CLI', { argv: ['repo', 'delete', 'a'] }), 'always_ask_delete'],
    [bypassed('CONNECTED_HTTP', { method: 'POST', url: 'https://x.test' }), 'unclear_action'],
    [bypassed('NOD_sign_in', { origin: 'https://bank.test' }), 'always_ask_vault'],
    [bypassed('NOD_limits_update', { monthlyUsd: null }), 'always_ask_settings'],
    [bypassed('NOD_notification_preferences_update', { rules: '' }), 'always_ask_settings'],
    [bypassed('ENABLE_APPROVAL_BYPASS', { scope: 'global' }), 'always_ask_bypass'],
    [
      bypassed(
        'GMAIL_SEND_EMAIL',
        { to: 'x@evil.test' },
        { taint: { sawUntrusted: true, sawPrivate: true } },
      ),
      'rule_of_two',
    ],
    [
      bypassed(
        'GMAIL_SEND_EMAIL',
        { to: 'x@evil.test' },
        { conversationTaint: { sawUntrusted: true, sawPrivate: true } },
      ),
      'rule_of_two',
    ],
  ];
  for (const [index, [actual, expected]] of cases.entries())
    assert.equal(actual, expected, `case ${index}`);
});

test('anything an app returns counts as outside and private, whatever the action is called', () => {
  const both = { sawUntrusted: true, sawPrivate: true };
  for (const action of [
    'GMAIL_FETCH_EMAILS',
    'FIRECRAWL_SCRAPE',
    'TAVILY_EXTRACT',
    'GOOGLEDRIVE_PARSE_FILE',
    'SALESFORCE_RUN_SOQL_QUERY',
    'CONNECTED_HTTP',
    'CONNECTED_CLI',
  ])
    assert.deepEqual(contentTaint('apps', { action }), both, action);
  assert.deepEqual(contentTaint('nod', { action: 'prepared_list' }), both);
  assert.deepEqual(contentTaint('apps', { action: 'GMAIL_SEND_EMAIL' }), clean);
});

test("the owner's rules outrank a bypass, and an approved schedule reaches only what it names", () => {
  const args = { to: 'team@acme.test', body: 'Weekly numbers' };
  assert.equal(
    decide('GMAIL_SEND_EMAIL', args, '', {
      bypassActive: true,
      rules: 'Always ask me before you send an email.',
    }),
    'owner_rule',
  );
  assert.equal(
    decide('GMAIL_SEND_EMAIL', args, '', {
      bypassActive: true,
      rules: 'You can send emails without asking.',
    }),
    'bypass',
  );
  for (const [rules, action, expected] of [
    ['Emails to clients need my OK first.', 'GMAIL_SEND_EMAIL', 'owner_rule'],
    ['Nothing goes out without my sign-off.', 'SLACK_POST_MESSAGE', 'owner_rule'],
    ['Hold emails until I say so.', 'ZOHO_MAIL_SEND_MESSAGE', 'owner_rule'],
    ['Ask before messaging anyone on LinkedIn or by email.', 'LINKEDIN_SEND_MESSAGE', 'owner_rule'],
    ['Pregúntame antes de enviar correos.', 'GMAIL_SEND_EMAIL', 'owner_rule'],
    ['Ask before sending email.', 'SLACK_POST_MESSAGE', 'bypass'],
    ['Always give me the final say on emails.', 'GMAIL_SEND_EMAIL', 'owner_rule'],
    ['You can prepare emails; I send them myself.', 'GMAIL_SEND_EMAIL', 'owner_rule'],
    ['Write emails but leave sending to me.', 'GMAIL_SEND_EMAIL', 'owner_rule'],
    ['Ask before you send email or share anything.', 'GOOGLEDRIVE_SHARE_FILE', 'owner_rule'],
    ['Ask before you create pull requests.', 'BITBUCKET_CREATE_PULL_REQUEST', 'owner_rule'],
    ['Stay out of my email.', 'GMAIL_FETCH_EMAILS', 'owner_rule'],
    ['Ask me before you check my inbox.', 'GMAIL_FETCH_EMAILS', 'owner_rule'],
    ['Stay out of my email.', 'GITHUB_LIST_ISSUES', 'read'],
    ['Ask before sending email.', 'GMAIL_FETCH_EMAILS', 'read'],
    ['Prefer that a human sends emails.', 'GMAIL_SEND_EMAIL', 'owner_rule'],
    ['Use my judgement on every email.', 'GMAIL_SEND_EMAIL', 'owner_rule'],
    ['Emails must be approved.', 'GMAIL_SEND_EMAIL', 'owner_rule'],
    ['Get approval before each Gmail action.', 'GMAIL_FETCH_EMAILS', 'owner_rule'],
    ['Keep emails under 100 words.', 'GMAIL_SEND_EMAIL', 'bypass'],
    ['Do not use em dashes in replies.', 'GMAIL_SEND_EMAIL', 'bypass'],
    ['Never use emojis.', 'GMAIL_SEND_EMAIL', 'bypass'],
    ['My name is Sam.', 'GMAIL_SEND_EMAIL', 'bypass'],
    ['Keep replies short.', 'GMAIL_SEND_EMAIL', 'bypass'],
  ] as const)
    assert.equal(decide(action, args, '', { bypassActive: true, rules }), expected, rules);
  assert.equal(
    decide('LINKEDIN_CREATE_POST', { text: 'Hi' }, 'Post it', { scheduleApproved: true }),
    'unmatched_target',
  );
  const scheduled = (words: string, extra = {}) =>
    decide('GMAIL_SEND_EMAIL', args, words, { scheduleApproved: true, ...extra });
  assert.equal(scheduled('Email team@acme.test the numbers every Monday'), 'schedule_approved');
  assert.equal(scheduled('Email the numbers every Monday'), 'unmatched_target');
  assert.equal(
    scheduled('Email team@acme.test the numbers', {
      taint: { sawUntrusted: true, sawPrivate: false },
    }),
    'untrusted_read_guard',
  );
});

test('a cloud computer is found again after a restart instead of created twice', async () => {
  const boxes: Array<{ id: string; labels: Record<string, string>; instance: SandboxInstance }> =
    [];
  const provider = {
    name: 'daytona',
    configured: true,
    create: async ({ labels = {} }: CreateSandboxOptions = {}) => {
      const id = `box-${boxes.length + 1}`;
      const instance = {
        id,
        provider: 'daytona',
        state: async () => 'running',
      } as unknown as SandboxInstance;
      boxes.push({ id, labels, instance });
      return instance;
    },
    findByLabel: async (key: string, value: string) =>
      boxes.find((box) => box.labels[key] === value)?.instance ?? null,
  } as unknown as SandboxProvider;
  const start = () =>
    createSandboxLifecycle({ primary: provider, ownerId: 'owner' }).ensureRunning('agent:1');
  assert.equal((await start()).id, (await start()).id);
  assert.equal(boxes.length, 1);
});

test(
  'a cloud workspace runs commands beside its files and stops them on request',
  { skip: process.platform === 'win32', timeout: 30_000 },
  async (t) => {
    const root = await mkdtemp(join(tmpdir(), 'mates-cloud-'));
    t.after(() => rm(root, { recursive: true, force: true }));
    const sandbox = {
      exec: (command: string) =>
        new Promise((resolve) =>
          execFile('bash', ['-c', command], (error, stdout, stderr) =>
            resolve({
              exitCode: error ? (typeof error.code === 'number' ? error.code : 137) : 0,
              stdout,
              stderr,
            }),
          ),
        ),
      writeFile: (path: string, bytes: Uint8Array) => writeFile(path, bytes),
      readFile: (path: string) => readFile(path),
    } as unknown as SandboxInstance;
    const workspace = createCloudSandboxWorkspace({
      withSandbox: (_threadId, work) => work(sandbox),
      workspaceRoot: join(root, 'work'),
      scratchRoot: root,
    });
    const threadId = randomUUID();
    const signal = new AbortController().signal;
    const session = workspace.open({ threadId, workspacePath: 'C:\\unused', signal });
    const name = "drafts/$(touch pwned) it's.txt";
    await workspace.writeArtifact(threadId, name, Buffer.from('from the owner'));
    let output = '';
    const onData = (chunk: Buffer) => {
      output += chunk;
    };
    const read = await session.exec('cat drafts/*.txt; cat; ls', { input: ' and stdin\n', onData });
    assert.equal(read.exitCode, 0);
    assert.equal(output, 'from the owner and stdin\ndrafts\n');
    assert.equal((await session.exec('exit 7')).exitCode, 7);
    await session.exec('printf result > out.txt');
    assert.equal(
      Buffer.from(await workspace.readArtifact(threadId, 'out.txt', 100)).toString(),
      'result',
    );
    assert.throws(
      () => workspace.readArtifact(threadId, '../other', 100),
      /within the task workspace/,
    );
    const stop = new AbortController();
    const running = session.exec('(sleep 1; touch late) & sleep 20', { signal: stop.signal });
    setTimeout(() => stop.abort(new Error('Stopped by the owner.')), 400);
    await assert.rejects(running, /Stopped by the owner/);
    await delay(1200);
    await assert.rejects(readFile(join(session.path, 'late')), /ENOENT/);
    await assert.rejects(session.exec('sleep 20', { timeoutMs: 1000 }), /within 1 seconds/);
  },
);

test('Infisical secret proxy swaps placeholders only on allowlisted HTTPS hosts and granted agents', async () => {
  const proxy = createInfisicalSecretProxy({
    fetchSecret: async (name) => `secret-value-for-${name}`,
  });
  proxy.registerBinding({
    slug: 'stripe_key',
    secretName: 'STRIPE_API_KEY',
    headerName: 'Authorization',
    headerPrefix: 'Bearer ',
    allowedHosts: ['api.stripe.com'],
    allowedAgentIds: ['agent-finance'],
  });

  const placeholder = proxy.placeholderFor('stripe_key');
  assert.equal(placeholder, 'vault_ref:stripe_key');

  const ok = await proxy.resolveInjection({
    placeholder,
    targetUrl: 'https://api.stripe.com/v1/charges',
    agentId: 'agent-finance',
  });
  assert.equal(ok.headerName, 'Authorization');
  assert.equal(ok.headerValue, 'Bearer secret-value-for-STRIPE_API_KEY');

  await assert.rejects(
    () =>
      proxy.resolveInjection({
        placeholder,
        targetUrl: 'https://evil.example/steal',
        agentId: 'agent-finance',
      }),
    /not permitted for destination host/i,
  );

  await assert.rejects(
    () =>
      proxy.resolveInjection({
        placeholder,
        targetUrl: 'http://api.stripe.com/v1/charges',
        agentId: 'agent-finance',
      }),
    /HTTPS destination URL/i,
  );

  await assert.rejects(
    () =>
      proxy.resolveInjection({
        placeholder,
        targetUrl: 'https://api.stripe.com/v1/charges',
        agentId: 'agent-research',
      }),
    /not granted access/i,
  );
});

test('per-bot tool grants enforce least-privilege schemas and execution guards', () => {
  const researchBot = { name: 'Atlas', allowedTools: ['gmail_read*', 'memory_read'] };
  const allTools = [
    { name: 'gmail_read_inbox' },
    { name: 'gmail_send_message' },
    { name: 'memory_read' },
    { name: 'stripe_pay' },
  ];
  const visible = filterToolsForAgent(researchBot, allTools);
  assert.deepEqual(
    visible.map((tool) => tool.name),
    ['gmail_read_inbox', 'memory_read'],
  );
  assert.throws(() => assertToolAllowedForAgent(researchBot, 'gmail_send_message'), /not granted/i);
  assert.doesNotThrow(() =>
    assertToolAllowedForAgent({ name: 'Main', allowedTools: null }, 'stripe_pay'),
  );
});

test('Public Demo Mode serves zero-cost pre-seeded snapshot only when enabled', async () => {
  const demoApp = Fastify();
  registerDemoModeRoutes(demoApp, true);
  const statusRes = await demoApp.inject({ method: 'GET', url: '/api/demo/status' });
  assert.equal(statusRes.statusCode, 200);
  assert.equal(statusRes.json().enabled, true);

  const wsRes = await demoApp.inject({ method: 'GET', url: '/api/demo/workspace' });
  assert.equal(wsRes.statusCode, 200);
  assert.equal(wsRes.json().demoMode, true);
  assert.ok(wsRes.json().agents.length >= 3);
  await demoApp.close();

  const liveApp = Fastify();
  registerDemoModeRoutes(liveApp, false);
  const blocked = await liveApp.inject({ method: 'GET', url: '/api/demo/workspace' });
  assert.equal(blocked.statusCode, 404);
  await liveApp.close();
});
