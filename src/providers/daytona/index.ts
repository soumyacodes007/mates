import { setTimeout as delay } from 'node:timers/promises';
import type {
  CreateSandboxOptions,
  SandboxComputerUse,
  SandboxExecResult,
  SandboxInstance,
  SandboxProvider,
  SandboxState,
} from '../../ports/sandbox.ts';

interface DaytonaSandboxRecord {
  id: string;
  state?: string;
  labels?: Record<string, string>;
  errorReason?: string;
}

interface DaytonaExecuteResponse {
  exitCode?: number;
  result?: string;
  stdout?: string;
  stderr?: string;
}

function normalizeState(state?: string): SandboxState {
  if (!state) return 'stopped';
  const lower = state.toLowerCase();
  if (lower === 'started' || lower === 'running') return 'running';
  if (
    lower === 'starting' ||
    lower === 'creating' ||
    lower === 'restoring' ||
    lower === 'pending_build'
  )
    return 'starting';
  if (lower === 'stopping' || lower === 'archiving') return 'stopping';
  if (lower === 'error' || lower === 'build_failed') return 'error';
  return 'stopped';
}

function shellQuote(value: string) {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

export function createDaytonaSandboxProvider(options: {
  apiKey?: string;
  apiUrl?: string;
  target?: string;
  defaultSnapshot?: string;
}): SandboxProvider {
  const apiKey = options.apiKey?.trim() || '';
  const apiUrl = (options.apiUrl?.trim() || 'https://app.daytona.io/api').replace(/\/+$/, '');
  const target = options.target?.trim() || undefined;
  const defaultSnapshot = options.defaultSnapshot?.trim() || undefined;
  const proxyUrlCache = new Map<string, string>();

  async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
    if (!apiKey) throw new Error('DAYTONA_API_KEY is not configured.');
    const response = await fetch(`${apiUrl}${path}`, {
      ...init,
      headers: {
        authorization: `Bearer ${apiKey}`,
        ...(init.body && !(init.body instanceof FormData)
          ? { 'content-type': 'application/json' }
          : {}),
        ...(init.headers ?? {}),
      },
    });
    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      throw new Error(
        `Daytona API ${init.method ?? 'GET'} ${path} failed (${response.status}): ${detail || response.statusText}`,
      );
    }
    if (response.status === 204) return undefined as T;
    const contentType = response.headers.get('content-type') ?? '';
    if (contentType.includes('application/json')) return (await response.json()) as T;
    return (await response.text()) as T;
  }

  async function getToolboxBase(sandboxId: string): Promise<string> {
    const cached = proxyUrlCache.get(sandboxId);
    if (cached) return cached;
    const response = await apiRequest<{ url?: string } | string>(
      `/sandbox/${encodeURIComponent(sandboxId)}/toolbox-proxy-url`,
    );
    const rawUrl = typeof response === 'string' ? response : response?.url;
    const base = (rawUrl || 'https://proxy.app.daytona.io/toolbox').replace(/\/+$/, '');
    const resolved = base.endsWith(`/${sandboxId}`) ? base : `${base}/${sandboxId}`;
    proxyUrlCache.set(sandboxId, resolved);
    return resolved;
  }

  async function toolboxRequest<T>(
    sandboxId: string,
    path: string,
    init: RequestInit = {},
  ): Promise<T> {
    const base = await getToolboxBase(sandboxId);
    const response = await fetch(`${base}${path}`, {
      ...init,
      headers: {
        authorization: `Bearer ${apiKey}`,
        ...(init.body && !(init.body instanceof FormData)
          ? { 'content-type': 'application/json' }
          : {}),
        ...(init.headers ?? {}),
      },
    });
    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      throw new Error(
        `Daytona Toolbox ${init.method ?? 'GET'} ${path} failed (${response.status}): ${detail || response.statusText}`,
      );
    }
    if (response.status === 204) return undefined as T;
    const contentType = response.headers.get('content-type') ?? '';
    if (contentType.includes('application/json')) return (await response.json()) as T;
    if (contentType.startsWith('image/') || contentType.includes('octet-stream')) {
      return Buffer.from(await response.arrayBuffer()) as T;
    }
    return (await response.text()) as T;
  }

  async function waitForState(
    sandboxId: string,
    desired: 'running' | 'stopped',
    timeoutMs = 90_000,
  ) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const record = await apiRequest<DaytonaSandboxRecord>(
        `/sandbox/${encodeURIComponent(sandboxId)}`,
      );
      const current = normalizeState(record.state);
      if (current === desired) return;
      if (current === 'error') {
        throw new Error(
          `Daytona sandbox ${sandboxId} entered error state: ${record.errorReason || 'unknown error'}`,
        );
      }
      await delay(1_000);
    }
    throw new Error(`Timed out waiting for Daytona sandbox ${sandboxId} to reach ${desired}.`);
  }

  function createComputerUse(sandboxId: string): SandboxComputerUse {
    return {
      async start() {
        await toolboxRequest(sandboxId, '/computeruse/start', { method: 'POST' });
      },
      async stop() {
        await toolboxRequest(sandboxId, '/computeruse/stop', { method: 'POST' });
      },
      async status() {
        const result = await toolboxRequest<Record<string, unknown>>(
          sandboxId,
          '/computeruse/status',
        );
        const vncUrl = await previewUrl(sandboxId, 6080).catch(() => null);
        return {
          active: Boolean(
            result?.status === 'running' || result?.status === 'active' || result?.active === true,
          ),
          display: typeof result?.display === 'string' ? result.display : ':0',
          ...(vncUrl ? { vncUrl } : {}),
        };
      },
      async screenshot() {
        const result = await toolboxRequest<
          Buffer | { screenshot?: string; data?: string; image?: string }
        >(sandboxId, '/computeruse/screenshot');
        if (Buffer.isBuffer(result)) return result;
        const encoded = result?.screenshot ?? result?.data ?? result?.image;
        if (!encoded) throw new Error('Daytona computerUse screenshot returned no image payload.');
        return Buffer.from(encoded.replace(/^data:image\/\w+;base64,/, ''), 'base64');
      },
      async click(x, y, button = 'left') {
        await toolboxRequest(sandboxId, '/computeruse/mouse/click', {
          method: 'POST',
          body: JSON.stringify({ x: Math.round(x), y: Math.round(y), button }),
        });
      },
      async doubleClick(x, y) {
        await toolboxRequest(sandboxId, '/computeruse/mouse/click', {
          method: 'POST',
          body: JSON.stringify({
            x: Math.round(x),
            y: Math.round(y),
            button: 'left',
            double: true,
          }),
        });
      },
      async move(x, y) {
        await toolboxRequest(sandboxId, '/computeruse/mouse/move', {
          method: 'POST',
          body: JSON.stringify({ x: Math.round(x), y: Math.round(y) }),
        });
      },
      async drag(fromX, fromY, toX, toY) {
        await toolboxRequest(sandboxId, '/computeruse/mouse/drag', {
          method: 'POST',
          body: JSON.stringify({
            startX: Math.round(fromX),
            startY: Math.round(fromY),
            endX: Math.round(toX),
            endY: Math.round(toY),
          }),
        });
      },
      async scroll(x, y, direction, amount = 3) {
        await toolboxRequest(sandboxId, '/computeruse/mouse/scroll', {
          method: 'POST',
          body: JSON.stringify({ x: Math.round(x), y: Math.round(y), direction, amount }),
        });
      },
      async type(text) {
        await toolboxRequest(sandboxId, '/computeruse/keyboard/type', {
          method: 'POST',
          body: JSON.stringify({ text }),
        });
      },
      async press(key, modifiers) {
        if (modifiers?.length) {
          await toolboxRequest(sandboxId, '/computeruse/keyboard/hotkey', {
            method: 'POST',
            body: JSON.stringify({ keys: [...modifiers, key].join('+') }),
          });
          return;
        }
        await toolboxRequest(sandboxId, '/computeruse/keyboard/press', {
          method: 'POST',
          body: JSON.stringify({ key }),
        });
      },
      async listWindows() {
        const result = await toolboxRequest<{
          windows?: Array<{ id?: string | number; title?: string; name?: string }>;
        }>(sandboxId, '/computeruse/display/windows');
        return (result?.windows ?? []).map((win, index) => ({
          id: String(win.id ?? index),
          title: win.title ?? win.name ?? '',
        }));
      },
    };
  }

  async function previewUrl(sandboxId: string, port: number): Promise<string | null> {
    const result = await apiRequest<{ url?: string; token?: string }>(
      `/sandbox/${encodeURIComponent(sandboxId)}/ports/${port}/preview-url`,
    );
    return result?.url ?? null;
  }

  function wrap(sandboxId: string): SandboxInstance {
    return {
      id: sandboxId,
      provider: 'daytona',
      async state() {
        const record = await apiRequest<DaytonaSandboxRecord>(
          `/sandbox/${encodeURIComponent(sandboxId)}`,
        );
        return normalizeState(record.state);
      },
      async start() {
        await apiRequest(`/sandbox/${encodeURIComponent(sandboxId)}/start`, { method: 'POST' });
        await waitForState(sandboxId, 'running');
      },
      async stop() {
        await apiRequest(`/sandbox/${encodeURIComponent(sandboxId)}/stop`, { method: 'POST' });
        await waitForState(sandboxId, 'stopped');
      },
      async destroy() {
        proxyUrlCache.delete(sandboxId);
        await apiRequest(`/sandbox/${encodeURIComponent(sandboxId)}`, { method: 'DELETE' });
      },
      async exec(command, execOptions): Promise<SandboxExecResult> {
        const envPrefix = execOptions?.env
          ? Object.entries(execOptions.env)
              .map(([k, v]) => `${k}=${shellQuote(v)}`)
              .join(' ') + ' '
          : '';
        const response = await toolboxRequest<DaytonaExecuteResponse>(
          sandboxId,
          '/process/execute',
          {
            method: 'POST',
            body: JSON.stringify({
              command: `${envPrefix}${command}`,
              ...(execOptions?.cwd ? { cwd: execOptions.cwd } : {}),
              ...(execOptions?.timeoutSeconds ? { timeout: execOptions.timeoutSeconds } : {}),
            }),
          },
        );
        return {
          exitCode: response.exitCode ?? 0,
          stdout: response.stdout ?? response.result ?? '',
          stderr: response.stderr ?? '',
        };
      },
      async writeFile(path, bytes) {
        const form = new FormData();
        form.append('file', new Blob([Buffer.from(bytes)]), 'upload');
        await toolboxRequest(sandboxId, `/files/upload?path=${encodeURIComponent(path)}`, {
          method: 'POST',
          body: form,
        });
      },
      async readFile(path) {
        const base = await getToolboxBase(sandboxId);
        const response = await fetch(`${base}/files/download?path=${encodeURIComponent(path)}`, {
          headers: { authorization: `Bearer ${apiKey}` },
        });
        if (!response.ok) {
          const detail = await response.text().catch(() => '');
          throw new Error(
            `Daytona file download failed (${response.status}): ${detail || response.statusText}`,
          );
        }
        return Buffer.from(await response.arrayBuffer());
      },
      previewUrl: (port) => previewUrl(sandboxId, port),
      computerUse: createComputerUse(sandboxId),
    };
  }

  return {
    name: 'daytona',
    configured: Boolean(apiKey),
    async create(createOptions?: CreateSandboxOptions) {
      const payload: Record<string, unknown> = {
        ...(createOptions?.name ? { name: createOptions.name } : {}),
        ...(createOptions?.snapshot || defaultSnapshot
          ? { snapshot: createOptions?.snapshot ?? defaultSnapshot }
          : {}),
        ...(target ? { target } : {}),
        ...(createOptions?.labels ? { labels: createOptions.labels } : {}),
        ...(createOptions?.autoStopMinutes !== undefined
          ? { autoStopInterval: createOptions.autoStopMinutes }
          : {}),
        ...(createOptions?.volumeId && createOptions?.volumeMountPath
          ? {
              volumes: [
                { volumeId: createOptions.volumeId, mountPath: createOptions.volumeMountPath },
              ],
            }
          : {}),
      };
      const created = await apiRequest<DaytonaSandboxRecord>('/sandbox', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      if (normalizeState(created.state) !== 'running') await waitForState(created.id, 'running');
      return wrap(created.id);
    },
    async get(id) {
      try {
        const found = await apiRequest<DaytonaSandboxRecord>(`/sandbox/${encodeURIComponent(id)}`);
        return wrap(found.id);
      } catch {
        return null;
      }
    },
    async findByLabel(key, value) {
      const all = await this.list();
      const match = all.find((item) => item.labels[key] === value);
      return match ? wrap(match.id) : null;
    },
    async list() {
      const result = await apiRequest<DaytonaSandboxRecord[]>('/sandbox');
      return (Array.isArray(result) ? result : []).map((item) => ({
        id: item.id,
        state: normalizeState(item.state),
        labels: item.labels ?? {},
      }));
    },
  };
}
