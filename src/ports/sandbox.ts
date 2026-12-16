export type SandboxState = 'stopped' | 'starting' | 'running' | 'stopping' | 'error';

export interface SandboxExecResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

export interface SandboxComputerUse {
  start(): Promise<void>;
  stop(): Promise<void>;
  status(): Promise<{ active: boolean; display?: string; vncUrl?: string }>;
  screenshot(): Promise<Buffer>;
  click(x: number, y: number, button?: 'left' | 'right' | 'middle'): Promise<void>;
  doubleClick(x: number, y: number): Promise<void>;
  move(x: number, y: number): Promise<void>;
  drag(fromX: number, fromY: number, toX: number, toY: number): Promise<void>;
  scroll(x: number, y: number, direction: 'up' | 'down', amount?: number): Promise<void>;
  type(text: string): Promise<void>;
  press(key: string, modifiers?: string[]): Promise<void>;
  listWindows(): Promise<Array<{ id: string; title: string; app?: string }>>;
}

export interface SandboxInstance {
  readonly id: string;
  readonly provider: 'daytona' | 'boat';
  state(): Promise<SandboxState>;
  start(): Promise<void>;
  stop(): Promise<void>;
  destroy(): Promise<void>;
  exec(
    command: string,
    options?: { cwd?: string; timeoutSeconds?: number; env?: Record<string, string> },
  ): Promise<SandboxExecResult>;
  writeFile(path: string, bytes: Uint8Array): Promise<void>;
  readFile(path: string): Promise<Uint8Array>;
  previewUrl?(port: number): Promise<string | null>;
  computerUse?: SandboxComputerUse;
}

export interface CreateSandboxOptions {
  name?: string;
  labels?: Record<string, string>;
  snapshot?: string;
  autoStopMinutes?: number;
  volumeId?: string;
  volumeMountPath?: string;
}

export interface SandboxProvider {
  readonly name: 'daytona' | 'boat';
  readonly configured: boolean;
  create(options?: CreateSandboxOptions): Promise<SandboxInstance>;
  get(id: string): Promise<SandboxInstance | null>;
  findByLabel(key: string, value: string): Promise<SandboxInstance | null>;
  list(): Promise<Array<{ id: string; state: SandboxState; labels: Record<string, string> }>>;
}
