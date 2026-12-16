import type {
  CreateSandboxOptions,
  SandboxExecResult,
  SandboxInstance,
  SandboxProvider,
  SandboxState,
} from '../../ports/sandbox.ts';

interface BoatSandboxResponse {
  id: string;
  state?: string;
  labels?: Record<string, string>;
}

function normalizeState(state?: string): SandboxState {
  if (!state) return 'stopped';
  const lower = state.toLowerCase();
  if (lower === 'running' || lower === 'started') return 'running';
  if (lower === 'starting' || lower === 'creating') return 'starting';
  if (lower === 'stopping') return 'stopping';
  if (lower === 'error' || lower === 'failed') return 'error';
  return 'stopped';
}

export function createBoatSandboxProvider(options: {
  apiKey?: string;
  baseUrl?: string;
}): SandboxProvider {
  const apiKey = options.apiKey?.trim() || '';
  const baseUrl = (options.baseUrl?.trim() || 'https://api.boat.dev/v1').replace(/\/+$/, '');

  async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
    if (!apiKey) throw new Error('BOAT_API_KEY is not configured.');
    const response = await fetch(`${baseUrl}${path}`, {
      ...init,
      headers: {
        authorization: `Bearer ${apiKey}`,
        'content-type': 'application/json',
        ...(init.headers ?? {}),
      },
    });
    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      throw new Error(
        `boat.dev request failed (${response.status}): ${detail || response.statusText}`,
      );
    }
    if (response.status === 204) return undefined as T;
    return (await response.json()) as T;
  }

  function wrap(id: string): SandboxInstance {
    return {
      id,
      provider: 'boat',
      async state() {
        const info = await request<BoatSandboxResponse>(`/sandboxes/${encodeURIComponent(id)}`);
        return normalizeState(info.state);
      },
      async start() {
        await request(`/sandboxes/${encodeURIComponent(id)}/start`, { method: 'POST' });
      },
      async stop() {
        await request(`/sandboxes/${encodeURIComponent(id)}/stop`, { method: 'POST' });
      },
      async destroy() {
        await request(`/sandboxes/${encodeURIComponent(id)}`, { method: 'DELETE' });
      },
      async exec(command, execOptions): Promise<SandboxExecResult> {
        return request<SandboxExecResult>(`/sandboxes/${encodeURIComponent(id)}/exec`, {
          method: 'POST',
          body: JSON.stringify({
            command,
            cwd: execOptions?.cwd,
            timeoutSeconds: execOptions?.timeoutSeconds,
            env: execOptions?.env,
          }),
        });
      },
      async writeFile(path, bytes) {
        await request(`/sandboxes/${encodeURIComponent(id)}/files`, {
          method: 'PUT',
          body: JSON.stringify({ path, contentBase64: Buffer.from(bytes).toString('base64') }),
        });
      },
      async readFile(path) {
        const result = await request<{ contentBase64: string }>(
          `/sandboxes/${encodeURIComponent(id)}/files?path=${encodeURIComponent(path)}`,
        );
        return Buffer.from(result.contentBase64, 'base64');
      },
    };
  }

  return {
    name: 'boat',
    configured: Boolean(apiKey),
    async create(createOptions?: CreateSandboxOptions) {
      const created = await request<BoatSandboxResponse>('/sandboxes', {
        method: 'POST',
        body: JSON.stringify({
          name: createOptions?.name,
          labels: createOptions?.labels,
          snapshot: createOptions?.snapshot,
          autoStopMinutes: createOptions?.autoStopMinutes,
        }),
      });
      return wrap(created.id);
    },
    async get(id) {
      try {
        const found = await request<BoatSandboxResponse>(`/sandboxes/${encodeURIComponent(id)}`);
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
      const result = await request<{ sandboxes?: BoatSandboxResponse[] }>('/sandboxes');
      return (result.sandboxes ?? []).map((item) => ({
        id: item.id,
        state: normalizeState(item.state),
        labels: item.labels ?? {},
      }));
    },
  };
}
