import type { DependencyPin } from '../acquire/contract.ts';
import { strongHashes } from '../acquire/integrity.ts';
import { byCodeUnit } from '../acquire/order.ts';
import type { SkippedBump } from '../core/result.ts';
import type { Bump, LockfileDiff } from './contract.ts';
import { type Lock, type LockEdge, type LockedPackage, LockRefusal, WHY } from './lock-model.ts';

/** The largest real lockfile that was tried needs 17,000. A hostile one could ask for billions. */
const MOST_STEPS = 300_000;
const MOST_NAME_LENGTH = 214;

/** The same dependency of the same place, before and after. */
interface EdgePair {
  readonly name: string;
  readonly before: LockEdge | null;
  readonly after: LockEdge | null;
}

/** One place in both lockfiles where a package is installed. */
interface Place {
  /** Name by which the code asks for it. */
  readonly name: string;
  readonly before: LockedPackage;
  readonly after: LockedPackage;
  /** Whether user code imports exactly this copy. */
  readonly importable: boolean;
}

function pairEdges(before: readonly LockEdge[], after: readonly LockEdge[]): readonly EdgePair[] {
  const old = new Map(before.map((edge) => [edge.name, edge]));
  const next = new Map(after.map((edge) => [edge.name, edge]));
  return [...new Set([...old.keys(), ...next.keys()])]
    .sort(byCodeUnit)
    .map((name) => ({ name, before: old.get(name) ?? null, after: next.get(name) ?? null }));
}

/** The version of an edge that the registry can give, or null. */
const loadable = (edge: LockEdge | null): LockedPackage | null =>
  edge?.target?.foreign === null ? edge.target : null;

function toPin({ name, before, after }: EdgePair): DependencyPin {
  const [from, to] = [loadable(before), loadable(after)];
  return {
    name,
    from: from?.version ?? null,
    to: to?.version ?? null,
    fromIntegrity: from?.integrity ?? null,
    toIntegrity: to?.integrity ?? null,
  };
}

/** Whether two installed copies can hold different code. */
function differs(before: LockedPackage | null, after: LockedPackage | null): boolean {
  if (before === null || after === null) return before !== after;
  return (
    before.name !== after.name ||
    before.version !== after.version ||
    before.foreign !== after.foreign ||
    before.source !== after.source
  );
}

/** A dependency that moved and that every installation has. */
const isRequiredMove = ({ before, after }: EdgePair): boolean =>
  before?.optional !== true &&
  after?.optional !== true &&
  differs(before?.target ?? null, after?.target ?? null);

const keyOf = ({ name, before, after }: Place): string =>
  JSON.stringify([name, before.version, after.version]);

/** Both sides name a strong hash and none is shared, although the version is the same. */
function hasOtherContent({ before, after }: Place): boolean {
  const [old, next] = [strongHashes(before.integrity), strongHashes(after.integrity)];
  return old.length > 0 && next.length > 0 && !old.some((hash) => next.includes(hash));
}

const reasonFor = ({ name, before, after }: Place): string | null =>
  after.foreign ??
  before.foreign ??
  (before.name !== name || after.name !== name ? WHY.alias : null);

/** Collects what the walk finds. The first place wins, and places of user code come first. */
class Findings {
  readonly #lockfile: string;
  readonly #isInner: (place: Place) => boolean;
  readonly #bumps = new Map<string, Bump>();
  readonly #skipped = new Map<string, SkippedBump>();

  constructor(lockfile: string, isInner: (place: Place) => boolean) {
    this.#lockfile = lockfile;
    this.#isInner = isInner;
  }

  #skip({ name, before, after }: Place, why: string): void {
    const [from, to] = [before.version, after.version].map(
      (version) => version?.slice(0, MOST_NAME_LENGTH) ?? null,
    );
    const entry = {
      name: name.slice(0, MOST_NAME_LENGTH),
      from: from ?? null,
      to: to ?? null,
      why,
    };
    this.#skipped.set(JSON.stringify(entry), entry);
  }

  #bump(place: Place, pins: readonly DependencyPin[]): void {
    const { name, before, after } = place;
    const { version: from, integrity: fromIntegrity } = before;
    const { version: to, integrity: toIntegrity } = after;
    if (from === null || to === null) return;
    const key = keyOf(place);
    const known = this.#bumps.get(key)?.pins ?? [];
    const names = new Set(known.map((pin) => pin.name));
    const merged = [...known, ...pins.filter((pin) => !names.has(pin.name))];
    const sorted = merged.sort((a, b) => byCodeUnit(a.name, b.name));
    const bump = { name, from, to, fromIntegrity, toIntegrity, pins: sorted };
    this.#bumps.set(key, { ...bump, lockfile: this.#lockfile });
  }

  /** A copy that user code cannot import must not be compared with what user code imports. */
  #inner(place: Place): void {
    const isListed = this.#bumps.has(keyOf(place));
    if (differs(place.before, place.after) && !isListed) this.#skip(place, WHY.inner);
  }

  add(place: Place, edges: readonly EdgePair[]): void {
    const moved = differs(place.before, place.after);
    const reason = reasonFor(place);
    if (reason !== null) {
      if (moved) this.#skip(place, reason);
      return;
    }
    if (!moved && hasOtherContent(place)) this.#skip(place, WHY.hash);
    if (this.#isInner(place)) {
      this.#inner(place);
      return;
    }
    const pinned = moved ? edges : edges.filter(isRequiredMove);
    if (moved || pinned.length > 0) this.#bump(place, pinned.map(toPin));
  }

  result(): LockfileDiff {
    const order = (a: { name: string }, b: { name: string }): number =>
      byCodeUnit(a.name, b.name) || byCodeUnit(JSON.stringify(a), JSON.stringify(b));
    return {
      bumps: [...this.#bumps.values()].sort(order),
      skipped: [...this.#skipped.values()].sort(order),
    };
  }
}

/** The places that user code imports from, in folders that both lockfiles know. */
function startPlaces(before: Lock, after: Lock): readonly Place[] {
  const folders = [...after.keys()].filter((folder) => before.has(folder)).sort(byCodeUnit);
  return folders.flatMap((folder) =>
    toPlaces(pairEdges(before.get(folder) ?? [], after.get(folder) ?? []), true),
  );
}

function toPlaces(edges: readonly EdgePair[], importable: boolean): readonly Place[] {
  return edges.flatMap(({ name, before, after }) => {
    const [old, next] = [before?.target ?? null, after?.target ?? null];
    return old === null || next === null ? [] : [{ name, before: old, after: next, importable }];
  });
}

/** The copies that user code can import, by name. */
function copiesIn(lock: Lock): ReadonlyMap<string, ReadonlySet<LockedPackage | null>> {
  const copies = new Map<string, Set<LockedPackage | null>>();
  for (const { name, target } of [...lock.values()].flat()) {
    copies.set(name, (copies.get(name) ?? new Set()).add(target));
  }
  return copies;
}

/**
 * Tells whether user code that imports the name gets another copy than this one, on either side.
 * Its call sites belong to that copy. A name that user code cannot import at all has none.
 */
function createInnerCheck(
  before: Lock,
  after: Lock,
  starts: readonly Place[],
): (place: Place) => boolean {
  const paired = new Set(starts.map(({ name }) => name));
  const [old, next] = [copiesIn(before), copiesIn(after)];
  return (place) =>
    !place.importable &&
    (paired.has(place.name) ||
      old.get(place.name)?.has(place.before) === false ||
      next.get(place.name)?.has(place.after) === false);
}

/** Numbers the installed copies in the order in which they are met. */
function createIds(): (one: LockedPackage) => number {
  const ids = new Map<LockedPackage, number>();
  return (one) => {
    const id = ids.get(one) ?? ids.size;
    ids.set(one, id);
    return id;
  };
}

/**
 * Walks both lockfiles side by side, from the packages that user code can import down to their
 * dependencies. Versions are paired by who asks for them, which stays right when an installer
 * moves a package to another folder.
 */
export function diffLocks(lockfile: string, before: Lock, after: Lock): LockfileDiff {
  const queue = [...startPlaces(before, after)];
  const findings = new Findings(lockfile, createInnerCheck(before, after, queue));
  const seen = new Set<string>();
  const idOf = createIds();
  let steps = 0;
  for (const place of queue) {
    // The name counts too: the same copy can be installed under its own name and as an alias.
    const key = JSON.stringify([idOf(place.before), idOf(place.after), place.name]);
    if (seen.has(key)) continue;
    seen.add(key);
    const edges = pairEdges(place.before.edges(), place.after.edges());
    steps += 1 + edges.length;
    if (steps > MOST_STEPS) throw new LockRefusal(WHY.tooComplex);
    findings.add(place, edges);
    queue.push(...toPlaces(edges, false));
  }
  return findings.result();
}
