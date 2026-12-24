import type { LockedVersions } from './acquire/contract.ts';
import { AcquireError } from './acquire/error.ts';
import { type Command, HELP, readCommand } from './cli-arguments.ts';
import {
  acquireReason,
  type Finished,
  isFailure,
  lockfileChanges,
  type Request,
  reportOn,
} from './cli-report.ts';
import { Stop } from './cli-stop.ts';
import type { Consumer, ImportMode, PackageFiles } from './core/model.ts';
import { RESULT_VERSION } from './core/result.ts';
import type { Git } from './node/contract.ts';
import { NPX_COMMAND } from './product.ts';
import { visible } from './render/escape.ts';
import { resultSentence } from './render/sentence.ts';
import { renderTerminal } from './render/terminal.ts';
import type { Services } from './services.ts';

type Compare = Extract<Command, { readonly run: 'compare' }>;
type Since = Extract<Command, { readonly run: 'since' }>;

const EXIT = { done: 0, failed: 1, usage: 2, unfinished: 3 } as const;

/** Lockfiles that can differ from the last commit without being committed. */
const LOCKFILES = ['package-lock.json', 'pnpm-lock.yaml', 'yarn.lock'] as const;

/** How most code loads the package today. */
function usualMode({ manifest: { type, module, exports } }: PackageFiles): ImportMode {
  const isCommon = type === 'commonjs' && module === null;
  return isCommon && !JSON.stringify(exports).includes('"import"') ? 'require' : 'import';
}

/** Without code of the user, every export of the package is a place to start from. */
async function compareExports(services: Services, request: Request): Promise<Finished> {
  const pair = await services.loadPair(request);
  const consumer: Consumer = { kind: 'exports', mode: usualMode(pair.after) };
  const result = services.analyze({ ...pair, consumer });
  return { report: { version: RESULT_VERSION, results: [result], skipped: [] }, finished: true };
}

/** Lockfiles in the order in which npm and pnpm would take them. */
const LOCKED = ['npm-shrinkwrap.json', ...LOCKFILES] as const;

/**
 * What the lockfile in the folder holds for the dependencies of a package. Without one that can be
 * read, the versions are chosen as for a new installation, and the reader is told why.
 */
async function lockedIn(
  services: Services,
  folder: string,
  name: string,
): Promise<LockedVersions | undefined> {
  const warn = (why: string): void =>
    services.warn(`${visible(why, 400)} The newest versions that fit are compared.\n`);
  for (const file of LOCKED) {
    try {
      const text = await services.readInside(folder, file);
      if (text === null) continue;
      const { versions, why } = services.readLocked(file, text, name);
      if (why === null) return versions;
      warn(`${file}: ${why}`);
    } catch (error) {
      if (!(error instanceof Stop)) throw error;
      warn(error.message);
    }
  }
  return undefined;
}

async function compareIn(services: Services, request: Request, folder: string): Promise<Finished> {
  const repository = await services.readRepository(folder);
  const locked = request.pins === null ? await lockedIn(services, folder, request.name) : undefined;
  const asked = locked === undefined ? request : { ...request, locked };
  const finished = await reportOn(services, repository, [asked], []);
  const [skipped] = finished.report.skipped;
  const [result] = finished.report.results;
  /** With one package, a wrong version is a mistake in the command and not a finding. */
  if (result?.reason === 'not_available') throw new Stop('unfinished', resultSentence(result));
  if (result === undefined && skipped !== undefined) {
    throw new Stop('unfinished', `${request.name} is ${skipped.why} in ${folder}.`);
  }
  return finished;
}

async function compare(services: Services, command: Compare): Promise<Finished> {
  const { name, from, to, pins, folder } = command;
  const request: Request = { name, from, to, pins, fromIntegrity: null, toIntegrity: null };
  return folder === null ? compareExports(services, request) : compareIn(services, request, folder);
}

async function baseOf(git: Git, branch: string): Promise<string> {
  try {
    return await git.mergeBase(branch);
  } catch {
    throw new Stop('unfinished', `git found no common commit with ${branch} in this folder.`);
  }
}

/** Committed and uncommitted changes of lockfiles since the branch was left. */
async function since(services: Services, { branch, folder }: Since): Promise<Finished> {
  const git = services.gitAt(folder);
  const base = await baseOf(git, branch);
  const paths = [...(await git.changedLockfiles(base, 'HEAD')), ...LOCKFILES];
  const changes = await lockfileChanges(services, git, folder, base, paths);
  if (changes.requests.length === 0) {
    const report = { version: RESULT_VERSION, results: [], skipped: changes.skipped } as const;
    return { report, finished: true };
  }
  const repository = await services.readRepository(folder);
  return reportOn(services, repository, changes.requests, changes.skipped);
}

/** JSON with everything hidden written as an escape, which reads back as the same text. */
const toJson = (value: unknown): string =>
  JSON.stringify(value, null, 2).replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, (one) =>
    one === '\n'
      ? one
      : [...Array(one.length).keys()]
          .map((index) => `\\u${one.charCodeAt(index).toString(16).padStart(4, '0')}`)
          .join(''),
  );

async function run(services: Services, command: Command): Promise<number> {
  if (command.run === 'help') {
    services.write(HELP);
    return EXIT.done;
  }
  if (command.run === 'version') {
    services.write(`${await services.version()}\n`);
    return EXIT.done;
  }
  const { report, finished } =
    command.run === 'since' ? await since(services, command) : await compare(services, command);
  const text = command.json
    ? `${toJson(report)}\n`
    : renderTerminal(report, { color: services.color });
  services.write(text);
  if (isFailure(report, command.failOn)) return EXIT.failed;
  if (finished) return EXIT.done;
  services.warn('Some packages could not be checked. The report says why.\n');
  return EXIT.unfinished;
}

/** Turns every failure into one sentence and an exit code. */
function explain(services: Services, error: unknown): number {
  if (error instanceof Stop) {
    const help = error.because === 'usage' ? ` See ${NPX_COMMAND} --help.` : '';
    services.warn(`${visible(error.message, 400)}${help}\n`);
    return EXIT[error.because];
  }
  const why =
    error instanceof AcquireError
      ? `${acquireReason(error)}: ${error.subject}`
      : error instanceof Error
        ? error.message
        : 'unknown reason';
  services.warn(`The check could not finish, because ${visible(why, 400)}.\n`);
  return EXIT.unfinished;
}

export async function runCli(args: readonly string[], services: Services): Promise<number> {
  try {
    return await run(services, readCommand(args));
  } catch (error) {
    return explain(services, error);
  }
}
