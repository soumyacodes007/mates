export interface SecretProxyBinding {
  slug: string;
  secretName: string;
  headerName: string;
  headerPrefix: string;
  allowedHosts: string[];
  allowedAgentIds?: string[] | null;
}

export interface SecretInjectionResult {
  headerName: string;
  headerValue: string;
  host: string;
}

export interface SecretProxy {
  readonly name: 'infisical';
  readonly configured: boolean;
  readonly proxyUrl?: string;
  placeholderFor(slug: string): string;
  registerBinding(binding: SecretProxyBinding): void;
  listBindings(): SecretProxyBinding[];
  resolveInjection(input: {
    placeholder: string;
    targetUrl: string;
    agentId?: string;
  }): Promise<SecretInjectionResult>;
}
