import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import type { PrivateObjectStore } from '../ports/object-storage.ts';
import type { AgentChannelsService } from './agent-channels.ts';
import type { AgentsService } from './agents.ts';
import { createMemoryService, memoryStorageKey } from './memory.ts';

type Scope = 'agent' | 'channel';

export function registerScopedMemoryRoutes(
  app: FastifyInstance,
  options: {
    pool: Pick<Pool, 'query'>;
    ownerId: string;
    store: PrivateObjectStore;
    agents: Pick<AgentsService, 'get'>;
    channels: Pick<AgentChannelsService, 'get'>;
    refresh?(): void;
  },
) {
  const { pool, ownerId, store } = options;
  async function memoryOf(scope: Scope, id: string) {
    const found = scope === 'agent' ? await options.agents.get(id) : await options.channels.get(id);
    if (!found || found.archivedAt)
      throw Object.assign(
        new Error(scope === 'agent' ? 'Agent not found.' : 'Channel not found.'),
        { statusCode: 404 },
      );
    return createMemoryService({
      pool,
      ownerId,
      store,
      storageKey: memoryStorageKey(
        scope === 'agent' ? { agentId: found.id } : { channelId: found.id },
      ),
    });
  }
  for (const [scope, base] of [
    ['agent', '/api/agents/:id/memory'],
    ['channel', '/api/agent-channels/:id/memory'],
  ] as const) {
    app.get<{ Params: { id: string } }>(base, async (request) =>
      (await memoryOf(scope, request.params.id)).view(),
    );
    app.post<{ Params: { id: string } }>(`${base}/notes`, async (request) => {
      const memory = await memoryOf(scope, request.params.id);
      await memory.add(request.body);
      options.refresh?.();
      return memory.view();
    });
    app.delete<{ Params: { id: string; area: string; slug: string } }>(
      `${base}/notes/:area/:slug`,
      async (request) => {
        const memory = await memoryOf(scope, request.params.id);
        await memory.forget(`${request.params.area}/${request.params.slug}`);
        options.refresh?.();
        return memory.view();
      },
    );
  }
}
