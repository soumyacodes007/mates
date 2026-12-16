import type { FastifyInstance } from 'fastify';

export interface DemoWorkspaceSnapshot {
  demoMode: true;
  readOnly: true;
  agents: Array<{
    id: string;
    slug: string;
    name: string;
    title: string;
    sandboxMode: 'daytona';
    avatar: { species: string };
  }>;
  channels: Array<{
    id: string;
    name: string;
    title: string;
    memberAgentIds: string[];
    leadAgentId: string;
  }>;
  sampleMessages: Array<{
    id: string;
    channelId: string;
    senderName: string;
    senderKind: 'owner' | 'agent';
    text: string;
    createdAt: string;
  }>;
  sampleRoutines: Array<{
    id: string;
    title: string;
    cron: string;
    targetName: string;
    lastStatus: 'succeeded';
    lastDurationMs: number;
  }>;
}

export function buildDemoWorkspaceSnapshot(): DemoWorkspaceSnapshot {
  const coordinatorId = '00000000-0000-4000-8000-000000000001';
  const researchId = '00000000-0000-4000-8000-000000000002';
  const coderId = '00000000-0000-4000-8000-000000000003';
  const launchRoomId = '00000000-0000-4000-8000-000000000101';

  return {
    demoMode: true,
    readOnly: true,
    agents: [
      {
        id: coordinatorId,
        slug: 'mates',
        name: 'Mates',
        title: 'Primary coordinator',
        sandboxMode: 'daytona',
        avatar: { species: 'orbkin' },
      },
      {
        id: researchId,
        slug: 'atlas',
        name: 'Atlas',
        title: 'Fast web & browser research',
        sandboxMode: 'daytona',
        avatar: { species: 'lanternet' },
      },
      {
        id: coderId,
        slug: 'koda',
        name: 'Koda',
        title: 'Code, PRs & cloud workspace',
        sandboxMode: 'daytona',
        avatar: { species: 'brassbit' },
      },
    ],
    channels: [
      {
        id: launchRoomId,
        name: 'Release Room',
        title: 'Parallel research + engineering handoffs',
        memberAgentIds: [coordinatorId, researchId, coderId],
        leadAgentId: coordinatorId,
      },
    ],
    sampleMessages: [
      {
        id: 'demo-msg-1',
        channelId: launchRoomId,
        senderName: 'You',
        senderKind: 'owner',
        text: 'Audit our docs landing page speed and open a PR for the top 2 fixes.',
        createdAt: '2026-12-15T08:00:00.000Z',
      },
      {
        id: 'demo-msg-2',
        channelId: launchRoomId,
        senderName: 'Mates',
        senderKind: 'agent',
        text: 'Assigned browser audit to Atlas and codebase patch to Koda (waiting on Atlas findings).',
        createdAt: '2026-12-15T08:00:02.000Z',
      },
      {
        id: 'demo-msg-3',
        channelId: launchRoomId,
        senderName: 'Atlas',
        senderKind: 'agent',
        text: 'Finished Lightpanda + Chromium check: hero PNG is 1.8 MB uncompressed and fonts block first paint. Saved trace to /data/workspaces/tasks/demo/findings.md.',
        createdAt: '2026-12-15T08:00:19.000Z',
      },
      {
        id: 'demo-msg-4',
        channelId: launchRoomId,
        senderName: 'Koda',
        senderKind: 'agent',
        text: 'Converted hero asset to WebP (-82% bytes) and added font-display: swap. Ready for approval to open PR #48.',
        createdAt: '2026-12-15T08:00:44.000Z',
      },
    ],
    sampleRoutines: [
      {
        id: 'demo-routine-1',
        title: 'Morning inbox & calendar digest',
        cron: '0 8 * * 1-5',
        targetName: 'Mates',
        lastStatus: 'succeeded',
        lastDurationMs: 4200,
      },
      {
        id: 'demo-routine-2',
        title: 'Nightly CI & dependency audit',
        cron: '0 2 * * *',
        targetName: 'Koda',
        lastStatus: 'succeeded',
        lastDurationMs: 11800,
      },
    ],
  };
}

export function registerDemoModeRoutes(app: FastifyInstance, enabled: boolean) {
  app.get('/api/demo/status', async () => ({
    enabled,
    readOnly: enabled,
    note: enabled
      ? 'Running in zero-cost Public Demo Mode. Connect your own provider key or sign in as owner for live runs.'
      : 'Live owner workspace.',
  }));

  app.get('/api/demo/workspace', async (_request, reply) => {
    if (!enabled) return reply.code(404).send({ error: 'Demo mode is not enabled.' });
    return buildDemoWorkspaceSnapshot();
  });
}
