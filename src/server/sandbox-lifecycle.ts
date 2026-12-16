import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type {
  CreateSandboxOptions,
  SandboxInstance,
  SandboxProvider,
  SandboxState,
} from '../ports/sandbox.ts';

export interface ManagedSandboxEntry {
  scopeKey: string;
  sandboxId: string;
  provider: 'daytona' | 'boat';
  desiredState: 'running' | 'stopped';
  observedState: SandboxState;
  lastActivityAt: number;
  activeRuns: number;
  instance: SandboxInstance;
}

export interface SandboxLifecycleStatus {
  scopeKey: string;
  sandboxId: string;
  provider: 'daytona' | 'boat';
  desiredState: 'running' | 'stopped';
  observedState: SandboxState;
  lastActivityAt: string;
  activeRuns: number;
}

const defaultIdleSleepMs = 15 * 60_000;
const defaultSweepMs = 60_000;

export function createSandboxLifecycle(options: {
  primary?: SandboxProvider;
  secondary?: SandboxProvider;
  ownerId: string;
  idleSleepMs?: number;
  sweepIntervalMs?: number;
  beforeSleep?: (entry: ManagedSandboxEntry) => Promise<void>;
  now?: () => number;
}) {
  const entries = new Map<string, ManagedSandboxEntry>();
  const pending = new Map<string, Promise<SandboxInstance>>();
  const idleSleepMs = options.idleSleepMs ?? defaultIdleSleepMs;
  const sweepIntervalMs = options.sweepIntervalMs ?? defaultSweepMs;
  const now = options.now ?? (() => Date.now());
  let timer: ReturnType<typeof setInterval> | null = null;

  function resolveProvider(preferred?: 'daytona' | 'boat'): SandboxProvider | undefined {
    if (preferred === 'boat' && options.secondary?.configured) return options.secondary;
    if (preferred === 'daytona' && options.primary?.configured) return options.primary;
    if (options.primary?.configured) return options.primary;
    if (options.secondary?.configured) return options.secondary;
    return undefined;
  }

  async function ensureRunning(
    scopeKey: string,
    createOptions?: CreateSandboxOptions & { preferredProvider?: 'daytona' | 'boat' },
  ): Promise<SandboxInstance> {
    const inflight = pending.get(scopeKey);
    if (inflight) return inflight;

    const task = (async () => {
      const existing = entries.get(scopeKey);
      if (existing) {
        existing.desiredState = 'running';
        existing.lastActivityAt = now();
        const currentState = await existing.instance.state();
        existing.observedState = currentState;
        if (currentState !== 'running') {
          await existing.instance.start();
          existing.observedState = 'running';
        }
        return existing.instance;
      }

      const provider = resolveProvider(createOptions?.preferredProvider);
      if (!provider)
        throw new Error(
          'No cloud sandbox provider is configured. Set DAYTONA_API_KEY or BOAT_API_KEY.',
        );

      const labelValue = `${options.ownerId}:${scopeKey}`;
      let instance = await provider.findByLabel('mates_scope', labelValue);
      if (!instance) {
        instance = await provider.create({
          ...createOptions,
          autoStopMinutes: createOptions?.autoStopMinutes ?? Math.ceil(idleSleepMs / 60_000),
          labels: {
            ...(createOptions?.labels ?? {}),
            mates_owner: options.ownerId,
            mates_scope: scopeKey,
          },
        });
      } else if ((await instance.state()) !== 'running') {
        await instance.start();
      }

      const entry: ManagedSandboxEntry = {
        scopeKey,
        sandboxId: instance.id,
        provider: provider.name,
        desiredState: 'running',
        observedState: 'running',
        lastActivityAt: now(),
        activeRuns: 0,
        instance,
      };
      entries.set(scopeKey, entry);
      return instance;
    })();

    pending.set(scopeKey, task);
    try {
      return await task;
    } finally {
      pending.delete(scopeKey);
    }
  }

  async function withSandbox<T>(
    scopeKey: string,
    work: (instance: SandboxInstance) => Promise<T>,
    createOptions?: CreateSandboxOptions & { preferredProvider?: 'daytona' | 'boat' },
  ): Promise<T> {
    const instance = await ensureRunning(scopeKey, createOptions);
    const entry = entries.get(scopeKey);
    if (entry) {
      entry.activeRuns += 1;
      entry.lastActivityAt = now();
    }
    try {
      return await work(instance);
    } finally {
      if (entry) {
        entry.activeRuns = Math.max(0, entry.activeRuns - 1);
        entry.lastActivityAt = now();
      }
    }
  }

  async function preWarm(scopeKey: string, preferredProvider?: 'daytona' | 'boat') {
    if (!resolveProvider(preferredProvider)) return null;
    return ensureRunning(scopeKey, { preferredProvider });
  }

  async function sleep(scopeKey: string): Promise<boolean> {
    const entry = entries.get(scopeKey);
    if (!entry || entry.activeRuns > 0) return false;
    entry.desiredState = 'stopped';
    if (entry.observedState === 'stopped') return true;
    await options.beforeSleep?.(entry);
    await entry.instance.stop();
    entry.observedState = 'stopped';
    return true;
  }

  async function sweepIdle(): Promise<string[]> {
    const slept: string[] = [];
    const current = now();
    for (const [scopeKey, entry] of entries) {
      if (
        entry.activeRuns === 0 &&
        entry.observedState === 'running' &&
        current - entry.lastActivityAt >= idleSleepMs
      ) {
        const ok = await sleep(scopeKey).catch(() => false);
        if (ok) slept.push(scopeKey);
      }
    }
    return slept;
  }

  function startReconciler() {
    if (timer) return;
    timer = setInterval(() => {
      void sweepIdle();
    }, sweepIntervalMs);
    timer.unref();
  }

  async function dispose() {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
  }

  function status(): SandboxLifecycleStatus[] {
    return [...entries.values()].map((entry) => ({
      scopeKey: entry.scopeKey,
      sandboxId: entry.sandboxId,
      provider: entry.provider,
      desiredState: entry.desiredState,
      observedState: entry.observedState,
      lastActivityAt: new Date(entry.lastActivityAt).toISOString(),
      activeRuns: entry.activeRuns,
    }));
  }

  function registerRoutes(app: FastifyInstance) {
    app.get('/api/sandboxes', async () => ({
      configured: Boolean(resolveProvider()),
      primary: options.primary?.configured ? options.primary.name : null,
      secondary: options.secondary?.configured ? options.secondary.name : null,
      sandboxes: status(),
    }));

    app.post('/api/sandboxes/wake', async (request) => {
      const body = z
        .object({
          scopeKey: z.string().trim().min(1).max(120),
          provider: z.enum(['daytona', 'boat']).optional(),
        })
        .strict()
        .parse(request.body);
      const instance = await ensureRunning(body.scopeKey, { preferredProvider: body.provider });
      return { sandboxId: instance.id, state: await instance.state() };
    });

    app.post('/api/sandboxes/sleep', async (request) => {
      const body = z
        .object({ scopeKey: z.string().trim().min(1).max(120) })
        .strict()
        .parse(request.body);
      const slept = await sleep(body.scopeKey);
      return { slept };
    });
  }

  return {
    ensureRunning,
    withSandbox,
    preWarm,
    sleep,
    sweepIdle,
    startReconciler,
    dispose,
    status,
    registerRoutes,
  };
}

export type SandboxLifecycle = ReturnType<typeof createSandboxLifecycle>;
