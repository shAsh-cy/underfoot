/** One release through the command line and through the Action, as both are shipped. */
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { PackageResult, Report } from '../../src/core/result.ts';
import { REPORT_URL } from '../../src/product.ts';
import { decodeShare } from '../../src/render/share.ts';
import { type ReleaseCase, type Side, versionsOf } from '../t3/cases.ts';
import type { Answers } from './answers.ts';

/** The page gives this name to pasted code, so the others use it too. */
export const CODE_FILE = 'code.ts';

const ROOT = path.resolve(import.meta.dirname, '../..');

interface Room {
  readonly folder: string;
  readonly environment: NodeJS.ProcessEnv;
}

function start({ folder, environment }: Room, program: string, args: readonly string[]): string {
  const preload = path.join(import.meta.dirname, 'preload.ts');
  const entry = path.join(ROOT, 'dist', program);
  return execFileSync(process.execPath, ['--import', preload, entry, ...args], {
    cwd: folder,
    encoding: 'utf8',
    env: environment,
  });
}

/** As npm writes it: each package has its version, and names what it depends on. */
function lockfile(one: ReleaseCase, side: Side): string {
  const versions = [...versionsOf(one, side)];
  const pinned = versions.filter(([name]) => name !== one.package);
  const dependencies = Object.fromEntries(pinned.map(([name, version]) => [name, `^${version}`]));
  const own = versions.map(([name, version]) => [
    `node_modules/${name}`,
    name === one.package ? { version, dependencies } : { version },
  ]);
  const root = { name: 'app', dependencies: { [one.package]: versions[0]?.[1] ?? '' } };
  return JSON.stringify({ lockfileVersion: 3, packages: { '': root, ...Object.fromEntries(own) } });
}

function commit(folder: string, one: ReleaseCase, side: Side): void {
  const git = (...args: readonly string[]): void =>
    void execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], {
      cwd: folder,
      stdio: 'ignore',
    });
  writeFileSync(path.join(folder, 'package-lock.json'), lockfile(one, side));
  git('add', '-A');
  git('commit', '--no-verify', '-m', side);
}

function resultIn(report: Report, name: string): PackageResult {
  const found = report.results.find((result) => result.package === name);
  if (found === undefined) throw new Error(`no result for ${name}`);
  return found;
}

function fromCommandLine(room: Room, one: ReleaseCase): PackageResult {
  const pins = one.pins.flatMap(({ name, from, to }) => ['--dep', `${name}@${from}..${to}`]);
  const args = [one.package, one.from, one.to, '--in', '.', '--json', ...pins];
  return resultIn(JSON.parse(start(room, 'cli.js', args)) as Report, one.package);
}

/** The Action has no output for machines. Its comment links to the whole result. */
async function fromAction(room: Room, one: ReleaseCase): Promise<PackageResult> {
  const summary = path.join(room.folder, '.git', 'summary.md');
  const event = path.join(room.folder, '.git', 'event.json');
  const repository = { full_name: 'o/r' };
  writeFileSync(event, JSON.stringify({ repository, pull_request: { number: 1 } }));
  writeFileSync(summary, '');
  const environment = {
    ...room.environment,
    GITHUB_WORKSPACE: room.folder,
    GITHUB_STEP_SUMMARY: summary,
    GITHUB_EVENT_PATH: event,
    GITHUB_EVENT_NAME: 'pull_request',
  };
  const log = start({ ...room, environment }, 'action.js', []);
  const text = readFileSync(summary, 'utf8');
  const links = [...text.matchAll(/\((https:[^)#]+)#([\w-]+)\)/g)];
  const results = await Promise.all(
    links
      .filter(([, address]) => address === REPORT_URL)
      .map(([, , fragment = '']) => decodeShare(fragment)),
  );
  const found = results.find(
    (outcome) => outcome.status === 'ok' && outcome.shared.result.package === one.package,
  );
  if (found?.status !== 'ok') throw new Error(`the Action has no link for ${one.package}: ${log}`);
  if (found.shared.shortened) throw new Error('the link holds only a part of the result');
  return found.shared.result;
}

/** Both results. The code of the case is the only file of a repository with two commits. */
export async function shippedResults(one: ReleaseCase, answers: Answers) {
  const folder = mkdtempSync(path.join(tmpdir(), 'parity-'));
  try {
    execFileSync('git', ['init', '--quiet'], { cwd: folder });
    mkdirSync(path.join(folder, '.git'), { recursive: true });
    const file = path.join(folder, '.git', 'answers.json');
    writeFileSync(file, JSON.stringify(answers));
    writeFileSync(path.join(folder, CODE_FILE), one.consumer.text);
    commit(folder, one, 'before');
    commit(folder, one, 'after');
    const { PATH } = process.env;
    const room = { folder, environment: { PATH, HOME: folder, ANSWERS: file } };
    return { commandLine: fromCommandLine(room, one), action: await fromAction(room, one) };
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}
