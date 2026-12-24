/**
 * Runs a script that loads third-party code. The child can read one folder, has no network, no
 * child process, no worker, no add-on, and no environment except PATH and the folder for the
 * coverage. See decision record 0040 for how the versions of Node differ.
 */
import { execFile, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);
const TIMEOUT_MS = 30_000;
const GUARD = fileURLToPath(new URL('./guard.cjs', import.meta.url));

export interface SandboxRequest {
  readonly script: string;
  /** The only folder that the script can read. */
  readonly folder: string;
  /** Folder for V8 coverage. It is the only one that can be written. */
  readonly coverage: string | null;
}

const knows = (flag: string): boolean => process.allowedNodeEnvironmentFlags.has(flag);

/** An own network namespace has no interfaces, so nothing can be reached from it. */
function canUnshare(): boolean {
  try {
    execFileSync('unshare', ['-rn', 'true'], { stdio: 'ignore', timeout: 5_000 });
    return true;
  } catch {
    return false;
  }
}

/** Words to put in front of the command so that it has no network, or null without a way. */
export function networkGuard(
  deniesNetwork = knows('--allow-net'),
  unshare: () => boolean = canUnshare,
): readonly string[] | null {
  if (deniesNetwork) return [];
  return unshare() ? ['unshare', '-rn'] : null;
}

/** Coverage needs the inspector, which `--permission` turns off unless this flag is there. */
export const canCover = (): boolean => knows('--allow-inspector');

export function sandboxArguments({ script, folder, coverage }: SandboxRequest): readonly string[] {
  const covered =
    coverage === null
      ? []
      : [
          '--allow-inspector',
          `--allow-fs-read=${GUARD}`,
          `--allow-fs-write=${coverage}`,
          `--require=${GUARD}`,
        ];
  return ['--permission', '--no-warnings', `--allow-fs-read=${folder}`, ...covered, script];
}

/** Gives what the script printed. Fails when the script fails or takes too long. */
export async function runSandboxed(request: SandboxRequest): Promise<string> {
  const guard = networkGuard();
  if (guard === null) {
    throw new Error('no way to turn the network off: use Node 26, or Linux with unshare');
  }
  const [command = process.execPath, ...rest] = [
    ...guard,
    process.execPath,
    ...sandboxArguments(request),
  ];
  const env = request.coverage === null ? {} : { NODE_V8_COVERAGE: request.coverage };
  const { stdout } = await run(command, rest, {
    cwd: request.folder,
    env: { ...env, PATH: process.env.PATH ?? '' },
    timeout: TIMEOUT_MS,
    killSignal: 'SIGKILL',
    maxBuffer: 8 * 1024 * 1024,
  });
  return stdout.trimEnd();
}
