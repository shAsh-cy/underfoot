import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

export interface TrackedFile {
  readonly path: string;
  readonly text: string;
}

const BINARY = /\.(?:woff2|png|ico|tgz|gz|webp)$/;

/** Runs git with an argument array and returns its output. */
export function git(...args: readonly string[]): string {
  return execFileSync('git', args, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
}

/** Text of every file that is tracked or about to be, without binaries. */
export function trackedFiles(): readonly TrackedFile[] {
  const listed = git('ls-files', '-z', '--cached', '--others', '--exclude-standard');
  const paths = [...new Set(listed.split('\0'))].filter((path) => path !== '');
  return paths
    .filter((path) => !BINARY.test(path))
    .flatMap((path) => {
      try {
        return [{ path, text: readFileSync(path, 'utf8') }];
      } catch {
        return [];
      }
    });
}

/** Prints the problems and sets the exit code. */
export function report(check: string, problems: readonly string[]): void {
  for (const problem of problems) process.stderr.write(`${check}: ${problem}\n`);
  if (problems.length > 0) process.exitCode = 1;
  else process.stdout.write(`${check}: ok\n`);
}
