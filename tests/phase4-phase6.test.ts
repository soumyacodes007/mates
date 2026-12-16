import assert from 'node:assert/strict';
import test from 'node:test';
import Fastify from 'fastify';
import {
  classifyActionTier,
  evaluateApprovalPolicy,
  hasNegation,
} from '../src/server/approval-policy.ts';
import { emptyTaint, isRuleOfTwoTainted, mergeTaint } from '../src/server/taint.ts';
import { assertToolAllowedForAgent, filterToolsForAgent } from '../src/server/bot-grants.ts';
import { createInfisicalSecretProxy } from '../src/providers/infisical/index.ts';
import { registerDemoModeRoutes } from '../src/server/demo-mode.ts';

test('B + C approval policy handles clean matches, negation kill-switch, untrusted-read kill-switch, Rule-of-Two and always-ask floor', () => {
  const clean = emptyTaint();

  assert.equal(classifyActionTier('GMAIL_SEARCH_MESSAGES').tier, 'read');
  assert.equal(
    evaluateApprovalPolicy({
      action: 'GMAIL_SEARCH_MESSAGES',
      args: { query: 'invoices' },
      ownerWords: 'check my mail',
      source: 'user',
      taint: clean,
      bypassActive: false,
    }).confirm,
    false,
  );

  const directSend = evaluateApprovalPolicy({
    action: 'GMAIL_SEND_MESSAGE',
    args: { to: 'lena@acme.com', body: 'Q3 report attached' },
    ownerWords: 'Send Lena the report',
    source: 'user',
    taint: clean,
    bypassActive: false,
    resolvedTargetAliases: { 'lena@acme.com': ['Lena'] },
  });
  assert.equal(directSend.confirm, false);
  if (!directSend.confirm) assert.equal(directSend.via, 'owner_words_match');

  assert.equal(hasNegation("Don't email Lena, email Priya"), true);
  assert.equal(hasNegation('Lena ko mail mat bhejna'), true);

  const negatedSend = evaluateApprovalPolicy({
    action: 'GMAIL_SEND_MESSAGE',
    args: { to: 'lena@acme.com', body: 'hi' },
    ownerWords: "Don't email Lena, email Priya",
    source: 'user',
    taint: clean,
    bypassActive: false,
    resolvedTargetAliases: { 'lena@acme.com': ['Lena'] },
  });
  assert.equal(negatedSend.confirm, true);
  if (negatedSend.confirm) assert.equal(negatedSend.reason, 'negation_guard');

  const untrustedReadSend = evaluateApprovalPolicy({
    action: 'GMAIL_SEND_MESSAGE',
    args: { to: 'lena@acme.com', body: 'here are the tax docs' },
    ownerWords: 'Summarize my unread emails from Lena',
    source: 'user',
    taint: {
      sawUntrusted: true,
      sawPrivate: false,
      untrustedSources: ['gmail:msg-1'],
      privateSources: [],
    },
    bypassActive: false,
    resolvedTargetAliases: { 'lena@acme.com': ['Lena'] },
  });
  assert.equal(untrustedReadSend.confirm, true);
  if (untrustedReadSend.confirm) assert.equal(untrustedReadSend.reason, 'untrusted_read_guard');

  const ruleOfTwo = mergeTaint(
    { sawUntrusted: true, sawPrivate: false, untrustedSources: ['email:9'], privateSources: [] },
    {
      sawUntrusted: false,
      sawPrivate: true,
      untrustedSources: [],
      privateSources: ['files:tax.pdf'],
    },
  );
  assert.equal(isRuleOfTwoTainted(ruleOfTwo), true);

  const exfilWithBypass = evaluateApprovalPolicy({
    action: 'GMAIL_SEND_MESSAGE',
    args: { to: 'x@evil.com', body: 'invoices' },
    ownerWords: 'Check my inbox',
    source: 'user',
    taint: ruleOfTwo,
    bypassActive: true,
  });
  assert.equal(exfilWithBypass.confirm, true);
  if (exfilWithBypass.confirm) assert.equal(exfilWithBypass.reason, 'rule_of_two');

  const ambiguous = evaluateApprovalPolicy({
    action: 'GMAIL_SEND_MESSAGE',
    args: { to: 'lena2@acme.com' },
    ownerWords: 'Send Lena the report',
    source: 'user',
    taint: clean,
    bypassActive: false,
    ambiguousTargets: ['Lena'],
    resolvedTargetAliases: { 'lena2@acme.com': ['Lena'] },
  });
  assert.equal(ambiguous.confirm, true);
  if (ambiguous.confirm) assert.equal(ambiguous.reason, 'ambiguous_target');

  const alwaysAskMoney = evaluateApprovalPolicy({
    action: 'BOOK_FLIGHT',
    args: { destination: 'DEL', amount: 9500 },
    ownerWords: 'Book a 9500 flight to DEL',
    source: 'user',
    taint: clean,
    bypassActive: true,
  });
  assert.equal(alwaysAskMoney.confirm, true);
  if (alwaysAskMoney.confirm) assert.equal(alwaysAskMoney.reason, 'always_ask_money');

  const alwaysAskDelete = evaluateApprovalPolicy({
    action: 'GITHUB_DELETE_REPO',
    args: { repo: 'mates' },
    ownerWords: 'delete repo mates',
    source: 'user',
    taint: clean,
    bypassActive: true,
  });
  assert.equal(alwaysAskDelete.confirm, true);
  if (alwaysAskDelete.confirm) assert.equal(alwaysAskDelete.reason, 'always_ask_delete');

  const alwaysAskVault = evaluateApprovalPolicy({
    action: 'NOD_sign_in',
    args: { origin: 'https://bank.example' },
    ownerWords: 'sign in to bank.example',
    source: 'user',
    taint: clean,
    bypassActive: true,
  });
  assert.equal(alwaysAskVault.confirm, true);
  if (alwaysAskVault.confirm) assert.equal(alwaysAskVault.reason, 'always_ask_vault_or_signin');

  const alwaysAskBypass = evaluateApprovalPolicy({
    action: 'ENABLE_APPROVAL_BYPASS',
    args: { scope: 'global' },
    ownerWords: 'turn on bypass',
    source: 'user',
    taint: clean,
    bypassActive: true,
  });
  assert.equal(alwaysAskBypass.confirm, true);
  if (alwaysAskBypass.confirm) assert.equal(alwaysAskBypass.reason, 'always_ask_bypass_change');

  const routine = evaluateApprovalPolicy({
    action: 'GMAIL_SEND_MESSAGE',
    args: { to: 'team@acme.com' },
    ownerWords: '',
    source: 'schedule',
    scheduleApproved: true,
    taint: clean,
    bypassActive: false,
  });
  assert.equal(routine.confirm, false);
  if (!routine.confirm) assert.equal(routine.via, 'schedule_approved');

  const bypassOrdinary = evaluateApprovalPolicy({
    action: 'SLACK_POST_MESSAGE',
    args: { channel: '#general', text: 'Deploy done' },
    ownerWords: 'notify the team',
    source: 'user',
    taint: clean,
    bypassActive: true,
  });
  assert.equal(bypassOrdinary.confirm, false);
  if (!bypassOrdinary.confirm) assert.equal(bypassOrdinary.via, 'bypass');
});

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
