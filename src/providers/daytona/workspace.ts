import { posix } from 'node:path';
import type { Workspace, WorkspaceExecOptions, WorkspaceSession } from '../../ports/computer.ts';
import type { SandboxInstance } from '../../ports/sandbox.ts';
import { threadIdentity } from '../../ports/thread-identity.ts';

function containedPath(root: string, threadId: string, relativePath: string) {
  const base = posix.join(root, threadIdentity(threadId));
  if (!relativePath || relativePath.includes('\0') || relativePath.includes('\\'))
    throw new Error('A workspace file path is required.');
  const full = posix.resolve(base, relativePath);
  if (full !== base && !full.startsWith(`${base}/`))
    throw new Error('Files must stay within the task workspace.');
  return full;
}

export function createCloudSandboxWorkspace(options: {
  resolveSandbox: (threadId: string) => Promise<SandboxInstance>;
  workspaceRoot?: string;
}): Workspace {
  const workspaceRoot = options.workspaceRoot ?? '/data/workspaces';

  return {
    async writeArtifact(threadId, path, bytes) {
      const sandbox = await options.resolveSandbox(threadId);
      const target = containedPath(workspaceRoot, threadId, path);
      const dir = posix.dirname(target);
      await sandbox.exec(`mkdir -p ${JSON.stringify(dir)}`);
      await sandbox.writeFile(target, bytes);
    },

    async readArtifact(threadId, path, maxBytes) {
      const sandbox = await options.resolveSandbox(threadId);
      const target = containedPath(workspaceRoot, threadId, path);
      const bytes = await sandbox.readFile(target);
      if (bytes.byteLength > maxBytes)
        throw new Error(`Artifact exceeds maximum size of ${maxBytes} bytes.`);
      return bytes;
    },

    open({ threadId, workspacePath }): WorkspaceSession {
      const cwd = workspacePath || posix.join(workspaceRoot, threadIdentity(threadId));
      return {
        path: cwd,
        instructions:
          'Cloud Daytona/boat sandbox workspace. Shared multi-agent task scratchpad lives under /data/workspaces/tasks/<taskId>/. Keep outputs inside the workspace.',
        async exec(command: string, execOptions?: WorkspaceExecOptions) {
          const sandbox = await options.resolveSandbox(threadId);
          await sandbox.exec(`mkdir -p ${JSON.stringify(cwd)}`);
          const timeoutSeconds = execOptions?.timeoutMs
            ? Math.max(1, Math.ceil(execOptions.timeoutMs / 1000))
            : 120;
          const result = await sandbox.exec(command, { cwd, timeoutSeconds });
          if (execOptions?.onData) {
            if (result.stdout) execOptions.onData(Buffer.from(result.stdout));
            if (result.stderr) execOptions.onData(Buffer.from(result.stderr));
          }
          return { exitCode: result.exitCode };
        },
      };
    },

    dispose() {},
  };
}
