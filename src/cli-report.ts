import type { AcquireCode } from './acquire/contract.ts';
import { AcquireError } from './acquire/error.ts';
import { findUses } from './core/consumer.ts';
import type { Consumer, UseScan } from './core/model.ts';
import {
  type CannotReadReason,
  type PackageResult,
  RESULT_VERSION,
  type Report,
  type SkippedBump,
} from './core/result.ts';
import type { Bump, Git, Repository } from './node/contract.ts';
import { LIMITS } from './product.ts';
import { logLine } from './render/escape.ts';
import type { Services } from './services.ts';

/** When a run ends with an error although the tool worked. */
export type FailOn = 'broken_import' | 'reaches' | 'never';

export const FAIL_ON: readonly FailOn[] = ['broken_import', 'reaches', 'never'];

export function isFailure({ results }: Report, failOn: FailOn): boolean {
  if (failOn === 'never') return false;
  return results.some(
    ({ kind }) => kind === 'broken_import' || (failOn === 'reaches' && kind === 'reaches'),
  );
}

export type Request = Omit<Bump, 'lockfile'>;
type FilesConsumer = Extract<Consumer, { readonly kind: 'files' }>;

export interface Finding {
  readonly result: PackageResult;
  /** False when the registry could not be asked, so that a second run can say more. */
  readonly finished: boolean;
}

/** A report, and whether every package was looked at. */
export interface Finished {
  readonly report: Report;
  readonly finished: boolean;
}

export const NOT_IMPORTED = 'not imported by your code';
export const TOO_MANY = `one run compares at most ${LIMITS.comparedPackages} packages`;

/** How many packages are loaded at the same time. Each can hold two versions in memory. */
const AT_ONCE = 3;

const ACQUIRE_REASONS: Readonly<Record<AcquireCode, string>> = {
  unknown_package: 'it is not on the npm registry',
  unknown_version: 'one of the versions is not on the npm registry',
  bad_name: 'its name is not a valid npm name',
  offline: 'the npm registry did not answer',
  registry: 'the npm registry gave an answer that we do not understand',
  over_limit: 'the archive is too large',
  integrity: 'the download does not match its hash',
  archive: 'the archive is not a valid npm package',
  cancelled: 'the download took too long',
};

const TRY_AGAIN: ReadonlySet<AcquireCode> = new Set(['offline', 'registry', 'cancelled']);

function withoutAnswer(
  { name, from, to }: Request,
  reason: CannotReadReason | null,
  detail: string | null,
): PackageResult {
  return {
    version: RESULT_VERSION,
    package: name,
    from,
    to,
    kind: 'cannot_read',
    reason,
    detail,
    changed: [],
    callSites: [],
    foundation: [],
    surface: [],
    dependencies: [],
    powers: [],
    read: { files: 0, functions: 0, unreadable: [], unparsed: [], notFollowed: [] },
  };
}

/** A sentence for a package that could not be downloaded. */
export const acquireReason = ({ code }: AcquireError): string => ACQUIRE_REASONS[code];

/** Compares one package. One that fails is a result of its own and does not end the run. */
async function compare(
  services: Services,
  request: Request,
  consumer: FilesConsumer,
  scan: UseScan,
): Promise<Finding> {
  try {
    const pair = await services.loadPair(request);
    const result = services.analyze({ ...pair, consumer });
    /** A file of the user that could not be parsed limits the answer just as much. */
    const unparsed = [...new Set([...result.read.unparsed, ...scan.unparsed])];
    return { result: { ...result, read: { ...result.read, unparsed } }, finished: true };
  } catch (error) {
    if (error instanceof AcquireError) {
      const reason = error.code === 'over_limit' ? 'over_limit' : 'not_available';
      const result = withoutAnswer(request, reason, acquireReason(error));
      return { result, finished: !TRY_AGAIN.has(error.code) };
    }
    /** This is a mistake in the tool, and the log is the only place where it can be seen. */
    const why = error instanceof Error ? error.message : 'unknown reason';
    services.warn(`${logLine(`${request.name}: ${why}`)}\n`);
    return { result: withoutAnswer(request, null, null), finished: false };
  }
}

/** Runs a few at a time and keeps the order. */
async function inTurns<Item, Out>(
  items: readonly Item[],
  work: (item: Item) => Promise<Out>,
): Promise<readonly Out[]> {
  const out = new Map<number, Out>();
  const queue = items.entries();
  const worker = async (): Promise<void> => {
    for (const [index, item] of queue) out.set(index, await work(item));
  };
  await Promise.all(Array.from({ length: AT_ONCE }, worker));
  return [...out].sort(([one], [other]) => one - other).map(([, value]) => value);
}

const keyOf = ({ name, from, to, pins }: Request): string =>
  JSON.stringify([name, from, to, pins?.map((pin) => [pin.name, pin.from, pin.to])]);

/** Why a package is not compared, or null when the code can reach it. */
function whySkipped({ uses, typeUses, looks = [], unparsed }: UseScan): string | null {
  if (uses.length + typeUses.length + looks.length > 0) return null;
  return unparsed.length > 0 ? 'named in a file of yours that could not be parsed' : NOT_IMPORTED;
}

/** Compares every package that the repository imports. */
export async function reportOn(
  services: Services,
  { files, aliases, refused }: Repository,
  requests: readonly Request[],
  skipped: readonly SkippedBump[],
): Promise<Finished> {
  const consumer: FilesConsumer = { kind: 'files', files, aliases };
  const scans = new Map<string, UseScan>();
  const scanOf = (name: string): UseScan => {
    const scan = scans.get(name) ?? findUses(consumer, name);
    scans.set(name, scan);
    return scan;
  };
  const all = [...new Map(requests.map((one) => [keyOf(one), one])).values()];
  const imported = all.filter((one) => whySkipped(scanOf(one.name)) === null);
  const used = imported.slice(0, LIMITS.comparedPackages);
  const over = imported
    .slice(LIMITS.comparedPackages)
    .map(({ name, from, to }) => ({ name, from, to, why: TOO_MANY }));
  /** A dependency that is compared together with its parent is part of that result. */
  const followed = new Set(used.flatMap(({ pins }) => (pins ?? []).map((pin) => pin.name)));
  const left = all.flatMap((one): readonly SkippedBump[] => {
    const why = whySkipped(scanOf(one.name));
    const { name, from, to } = one;
    return why === null || followed.has(name) ? [] : [{ name, from, to, why }];
  });
  const findings = await inTurns(used, (one) => compare(services, one, consumer, scanOf(one.name)));
  return {
    report: {
      version: RESULT_VERSION,
      results: findings.map(({ result }) => result),
      skipped: [
        ...new Map(
          [...skipped, ...over, ...left].map((one) => [JSON.stringify(one), one]),
        ).values(),
      ],
      ...(refused.length === 0 ? {} : { unread: refused }),
    },
    finished: over.length === 0 && findings.every(({ finished }) => finished),
  };
}

export interface LockfileChanges {
  readonly requests: readonly Request[];
  readonly skipped: readonly SkippedBump[];
  /** Whether any lockfile differs at all. */
  readonly any: boolean;
}

/** What changed in lockfiles between a commit and the files on disk. */
export async function lockfileChanges(
  services: Services,
  git: Git,
  root: string,
  base: string,
  paths: readonly string[],
): Promise<LockfileChanges> {
  const requests: Request[] = [];
  const skipped: SkippedBump[] = [];
  let any = false;
  for (const file of new Set(paths)) {
    const [before, after] = await Promise.all([
      git.show(base, file),
      services.readInside(root, file),
    ]);
    if (before === after) continue;
    any = true;
    const diff = services.diffLockfile(file, before, after);
    requests.push(...diff.bumps);
    skipped.push(...diff.skipped);
  }
  return { requests, skipped, any };
}
