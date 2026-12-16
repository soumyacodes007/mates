import type {
  SecretInjectionResult,
  SecretProxy,
  SecretProxyBinding,
} from '../../ports/secret-proxy.ts';

const placeholderPrefix = 'vault_ref:';
const slugPattern = /^[a-z0-9][a-z0-9_-]{0,63}$/;

interface CachedSecret {
  value: string;
  expiresAt: number;
}

function normalizeHost(rawUrl: string): string {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'https:')
    throw new Error('Secret proxy injection requires an HTTPS destination URL.');
  return parsed.hostname.toLowerCase();
}

export function createInfisicalSecretProxy(options: {
  apiUrl?: string;
  proxyUrl?: string;
  token?: string;
  projectId?: string;
  environment?: string;
  cacheTtlMs?: number;
  fetchSecret?: (secretName: string) => Promise<string>;
}): SecretProxy {
  const apiUrl = (options.apiUrl?.trim() || 'https://app.infisical.com').replace(/\/+$/, '');
  const proxyUrl = options.proxyUrl?.trim() || undefined;
  const token = options.token?.trim() || '';
  const projectId = options.projectId?.trim() || '';
  const environment = options.environment?.trim() || 'prod';
  const cacheTtlMs = options.cacheTtlMs ?? 60_000;
  const bindings = new Map<string, SecretProxyBinding>();
  const cache = new Map<string, CachedSecret>();

  async function loadSecretValue(secretName: string): Promise<string> {
    const cached = cache.get(secretName);
    if (cached && cached.expiresAt > Date.now()) return cached.value;
    let value: string;
    if (options.fetchSecret) {
      value = await options.fetchSecret(secretName);
    } else {
      if (!token || !projectId)
        throw new Error(
          'Infisical secret proxy requires INFISICAL_TOKEN and INFISICAL_PROJECT_ID.',
        );
      const query = new URLSearchParams({
        workspaceId: projectId,
        environment,
      });
      const response = await fetch(
        `${apiUrl}/api/v3/secrets/raw/${encodeURIComponent(secretName)}?${query.toString()}`,
        {
          headers: { authorization: `Bearer ${token}` },
        },
      );
      if (!response.ok) {
        const detail = await response.text().catch(() => '');
        throw new Error(
          `Infisical secret lookup failed (${response.status}): ${detail || response.statusText}`,
        );
      }
      const payload = (await response.json()) as { secret?: { secretValue?: string } };
      const resolved = payload.secret?.secretValue;
      if (!resolved) throw new Error(`Infisical returned an empty value for ${secretName}.`);
      value = resolved;
    }
    cache.set(secretName, { value, expiresAt: Date.now() + cacheTtlMs });
    return value;
  }

  return {
    name: 'infisical',
    configured: Boolean((token && projectId) || options.fetchSecret),
    proxyUrl,

    placeholderFor(slug: string): string {
      const clean = slug.trim().toLowerCase();
      if (!slugPattern.test(clean)) throw new Error(`Invalid secret binding slug: ${slug}`);
      return `${placeholderPrefix}${clean}`;
    },

    registerBinding(binding: SecretProxyBinding): void {
      const clean = binding.slug.trim().toLowerCase();
      if (!slugPattern.test(clean)) throw new Error(`Invalid secret binding slug: ${binding.slug}`);
      if (!binding.allowedHosts.length)
        throw new Error(`Secret binding ${clean} must allowlist at least one HTTPS host.`);
      bindings.set(clean, {
        ...binding,
        slug: clean,
        allowedHosts: binding.allowedHosts.map((host) => host.trim().toLowerCase()),
      });
    },

    listBindings(): SecretProxyBinding[] {
      return [...bindings.values()];
    },

    async resolveInjection(input): Promise<SecretInjectionResult> {
      if (!input.placeholder.startsWith(placeholderPrefix))
        throw new Error('Invalid secret placeholder token.');
      const slug = input.placeholder.slice(placeholderPrefix.length);
      const binding = bindings.get(slug);
      if (!binding)
        throw Object.assign(new Error(`Unknown secret binding: ${slug}`), { statusCode: 404 });

      const host = normalizeHost(input.targetUrl);
      if (!binding.allowedHosts.includes(host)) {
        throw Object.assign(
          new Error(`Secret ${slug} is not permitted for destination host ${host}.`),
          { statusCode: 403 },
        );
      }
      if (
        binding.allowedAgentIds &&
        binding.allowedAgentIds.length > 0 &&
        (!input.agentId || !binding.allowedAgentIds.includes(input.agentId))
      ) {
        throw Object.assign(new Error(`Agent is not granted access to secret ${slug}.`), {
          statusCode: 403,
        });
      }

      const secretValue = await loadSecretValue(binding.secretName);
      return {
        headerName: binding.headerName,
        headerValue: binding.headerPrefix ? `${binding.headerPrefix}${secretValue}` : secretValue,
        host,
      };
    },
  };
}
