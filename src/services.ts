import { appendFile, lstat, readFile, realpath } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import type { LoadedPair, PairRequest } from './acquire/contract.ts';
import { loadPair } from './acquire/pair.ts';
import { createRegistry } from './acquire/registry.ts';
import { Stop } from './cli-stop.ts';
import { analyze } from './core/analyze.ts';
import type { AnalyzeInput } from './core/model.ts';
import type { PackageResult } from './core/result.ts';
import { createDiskCache } from './node/cache.ts';
import type { DiffLockfile, Git, ReadLocked, ReadRepository } from './node/contract.ts';
import { createGit } from './node/git.ts';
import { diffLockfile, readLocked } from './node/lockfile.ts';
import { readRepository } from './node/repository.ts';
import { LIMITS, SLUG } from './product.ts';

export interface ApiRequest {
  readonly method: 'GET' | 'POST' | 'PATCH';
  readonly headers: Readonly<Record<string, string>>;
  readonly body?: string;
  readonly redirect: 'error';
  readonly signal: AbortSignal;
}

/** Everything the command line and the Action do to the world outside. Tests replace it. */
export interface Services {
  readonly loadPair: (request: PairRequest) => Promise<LoadedPair>;
  readonly analyze: (input: AnalyzeInput) => PackageResult;
  readonly diffLockfile: DiffLockfile;
  readonly readLocked: ReadLocked;
  readonly readRepository: ReadRepository;
  readonly gitAt: (root: string) => Git;
  /** A file below the root, or null when there is none. Links are not followed. */
  readonly readInside: (root: string, file: string) => Promise<string | null>;
  /** A file that the runner names. */
  readonly readText: (file: string) => Promise<string>;
  readonly appendText: (file: string, text: string) => Promise<void>;
  readonly request: (url: string, init: ApiRequest) => Promise<Response>;
  readonly write: (text: string) => void;
  readonly warn: (text: string) => void;
  readonly color: boolean;
  /** Version of this tool. */
  readonly version: () => Promise<string>;
}

function runAnalysis(input: AnalyzeInput): PackageResult {
  const steps = analyze(input, { now: () => performance.now(), budgetMs: LIMITS.analysisMs });
  for (;;) {
    const step = steps.next();
    if (step.done === true) return step.value;
  }
}

/** A pull request can replace a lockfile with a link to any file of the machine. */
async function readInside(root: string, file: string): Promise<string | null> {
  const target = path.resolve(root, file);
  const stats = await lstat(target).catch(() => null);
  if (stats === null) return null;
  const [realRoot, realTarget] = await Promise.all([realpath(root), realpath(target)]);
  if (!stats.isFile() || !realTarget.startsWith(`${realRoot}${path.sep}`)) {
    throw new Stop('unfinished', `${file} is a link or a folder, so it was not read.`);
  }
  if (stats.size > LIMITS.lockfileBytes) {
    throw new Stop('unfinished', `${file} is over the size limit, so it was not read.`);
  }
  return readFile(target, 'utf8');
}

/**
 * Read when it is asked for. In a bundle, the manifest would make `dist` differ after every update
 * of a development dependency. The file is one folder up from here, and from the bundle.
 */
async function ownVersion(): Promise<string> {
  const text = await readFile(new URL('../package.json', import.meta.url), 'utf8');
  return String((JSON.parse(text) as { readonly version?: unknown }).version);
}

const cacheFolder = (): string =>
  path.join(process.env.XDG_CACHE_HOME ?? path.join(homedir(), '.cache'), SLUG);

/** The real world. The Action starts on an empty machine, so a cache would only cost time. */
export function createServices(options: { readonly cache: boolean }): Services {
  const cache = options.cache ? createDiskCache(cacheFolder(), LIMITS) : null;
  const registry = createRegistry({ fetch, cache, limits: LIMITS });
  return {
    loadPair: (request) => loadPair(registry, request),
    analyze: runAnalysis,
    diffLockfile,
    readLocked,
    readRepository,
    gitAt: createGit,
    readInside,
    readText: (file) => readFile(file, 'utf8'),
    appendText: (file, text) => appendFile(file, text),
    request: (url, init) => fetch(url, init),
    write: (text) => void process.stdout.write(text),
    warn: (text) => void process.stderr.write(text),
    color: process.stdout.isTTY === true && !process.env.NO_COLOR,
    version: ownVersion,
  };
}
