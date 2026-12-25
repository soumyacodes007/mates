import { randomUUID } from 'node:crypto';
import { posix } from 'node:path';
import type { Workspace, WorkspaceExecOptions, WorkspaceSession } from '../../ports/computer.ts';
import type { SandboxInstance } from '../../ports/sandbox.ts';
import { threadIdentity } from '../../ports/thread-identity.ts';

const quote = (value: string) => `'${value.replaceAll("'", `'\\''`)}'`;

function containedPath(base: string, relativePath: string) {
  if (!relativePath || relativePath.includes('\0') || relativePath.includes('\\'))
    throw new Error('A workspace file path is required.');
  const full = posix.resolve(base, relativePath);
  if (!full.startsWith(`${base}/`)) throw new Error('Files must stay within the task workspace.');
  return full;
}

export function createCloudSandboxWorkspace(options: {
  withSandbox<T>(threadId: string, work: (sandbox: SandboxInstance) => Promise<T>): Promise<T>;
  workspaceRoot?: string;
  scratchRoot?: string;
}): Workspace {
  const root = options.workspaceRoot ?? '/workspace';
  const scratch = options.scratchRoot ?? '/tmp';
  const home = (threadId: string) => posix.join(root, threadIdentity(threadId));

  async function run(
    sandbox: SandboxInstance,
    script: string,
    {
      input,
      signal,
      timeoutMs = 600_000,
    }: Pick<WorkspaceExecOptions, 'input' | 'signal' | 'timeoutMs'> = {},
  ) {
    const job = `${scratch}/mates-${randomUUID()}`;
    const limit = AbortSignal.timeout(Math.max(1000, timeoutMs));
    const ended = signal ? AbortSignal.any([signal, limit]) : limit;
    ended.throwIfAborted();
    if (input !== undefined) await sandbox.writeFile(`${job}.in`, Buffer.from(input));
    await sandbox.writeFile(
      `${job}.sh`,
      Buffer.from(
        `echo $$ > ${job}.pid\n[ -e ${job}.stop ] && exit 130\nexec < ${input === undefined ? '/dev/null' : `${job}.in`}\n${script}\n`,
      ),
    );
    let stopped = () => {};
    const stop = new Promise<never>((_resolve, reject) => {
      stopped = () => {
        void (async () => {
          await sandbox.writeFile(
            `${job}.stop`,
            Buffer.from(`[ ! -s ${job}.pid ] || kill -KILL -- "-$(cat ${job}.pid)"\n`),
          );
          await sandbox.exec(`bash ${job}.stop`, { timeoutSeconds: 30 });
        })().then(
          () =>
            reject(
              signal?.aborted
                ? signal.reason
                : new Error(
                    `The command did not finish within ${Math.ceil(timeoutMs / 1000)} seconds and was stopped.`,
                  ),
            ),
          (cause: unknown) =>
            reject(
              new Error(
                `The cloud computer did not confirm that the command stopped: ${cause instanceof Error ? cause.message : String(cause)}`,
              ),
            ),
        );
      };
      ended.addEventListener('abort', stopped, { once: true });
      if (ended.aborted) stopped();
    });
    const result = sandbox.exec(`setsid --wait bash ${job}.sh`, {
      timeoutSeconds: Math.ceil(timeoutMs / 1000) + 60,
    });
    result.catch(() => {});
    try {
      const finished = await Promise.race([result, stop]);
      return ended.aborted ? await stop : finished;
    } finally {
      ended.removeEventListener('abort', stopped);
      void sandbox
        .exec(`rm -f ${job}.in ${job}.sh ${job}.pid ${job}.stop`, { timeoutSeconds: 30 })
        .catch(() => {});
    }
  }

  async function prepare(sandbox: SandboxInstance, folder: string, base: string) {
    const made = await run(
      sandbox,
      `[ -d ${quote(base)} ] || mkdir -p ${quote(base)} 2>/dev/null || { sudo -n mkdir -p ${quote(base)} && sudo -n chown "$(id -u):$(id -g)" ${quote(base)}; }\nmkdir -p ${quote(folder)}`,
      { timeoutMs: 60_000 },
    );
    if (made.exitCode)
      throw new Error(
        `The cloud computer could not open its workspace folder (exit ${made.exitCode}): ${made.stderr.trim() || made.stdout.trim()}`,
      );
  }

  return {
    writeArtifact(threadId, path, bytes) {
      const base = home(threadId);
      const target = containedPath(base, path);
      return options.withSandbox(threadId, async (sandbox) => {
        await prepare(sandbox, posix.dirname(target), base);
        await sandbox.writeFile(target, bytes);
      });
    },

    readArtifact(threadId, path, maxBytes) {
      const target = containedPath(home(threadId), path);
      return options.withSandbox(threadId, async (sandbox) => {
        const bytes = await sandbox.readFile(target);
        if (bytes.byteLength > maxBytes)
          throw new Error(`Artifact exceeds maximum size of ${maxBytes} bytes.`);
        return bytes;
      });
    },

    open({ threadId, signal: open }): WorkspaceSession {
      const cwd = home(threadId);
      return {
        path: cwd,
        instructions:
          "This workspace is on the agent's own cloud computer, not in Mates' sandbox. Check that a program is installed before relying on it. Connected command-line apps run in Mates' sandbox and cannot see these files.",
        exec(command, { input, signal, timeoutMs, onData } = {}) {
          return options.withSandbox(threadId, async (sandbox) => {
            await prepare(sandbox, cwd, cwd);
            const result = await run(sandbox, `cd ${quote(cwd)} || exit 126\n${command}`, {
              input,
              signal: signal ? AbortSignal.any([signal, open]) : open,
              timeoutMs,
            });
            if (result.stdout) onData?.(Buffer.from(result.stdout));
            if (result.stderr) onData?.(Buffer.from(result.stderr));
            return { exitCode: result.exitCode };
          });
        },
      };
    },

    dispose() {},
  };
}
