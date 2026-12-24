import type { Check } from './clock.ts';
import { compareUnits, type Difference, inOrder } from './compare.ts';
import { compareCycles } from './cycles.ts';
import { openFiles } from './files.ts';
import { Forms } from './forms.ts';
import { type Connected, connect, linkChanged, linkProgram, unitKey } from './link.ts';
import { compareLive } from './live.ts';
import type { Program } from './load.ts';
import { compareLoaders } from './loaders.ts';
import { compareLoads } from './loads.ts';
import { compareMakers, compareTaken } from './makers.ts';
import { compareMarks } from './marked.ts';
import { type EntryPair, matchUnits } from './match.ts';
import { compareOrder } from './order.ts';
import { type FileUnit, isUnparsed } from './program.ts';
import { compareReadFiles } from './readfiles.ts';
import { compareClassNames } from './renamed.ts';
import { Sameness, type Sides } from './same.ts';
import { compareStatics } from './statics.ts';
import { compareTables } from './tables.ts';
import { declaredLater } from './undeclared.ts';

/** Both versions, linked, with everything that differs. */
export interface Review {
  readonly sides: Sides;
  readonly after: Connected;
  readonly sameness: Sameness;
  /** By the key of the unit in the new version. */
  readonly differences: Map<string, Difference>;
}

/** A unit can differ in its own code and in what runs in its place. */
function merged(one: Difference, other: Difference): Difference {
  return {
    ...one,
    changes: inOrder(new Set([...one.changes, ...other.changes])),
    names: [...new Set([...one.names, ...other.names])],
  };
}

function add(review: Review, difference: Difference): void {
  const key = unitKey(review.after, difference.after);
  review.after.changed.add(difference.after);
  const known = review.differences.get(key);
  review.differences.set(key, known === undefined ? difference : merged(known, difference));
}

/** Statements of a module are compared apart, unless the whole file could not be read. */
const isCompared = (unit: FileUnit): boolean => unit.kind !== 'load' || isUnparsed(unit);

/** Links both versions, pairs their units and compares every pair. */
export function reviewPrograms(
  before: Program,
  after: Program,
  entries: readonly EntryPair[],
  check: Check,
): Review {
  const old = linkProgram(before, check);
  check();
  const now = connect(linkProgram(after, check), check);
  const forms = new Forms(old, now);
  const sides: Sides = {
    before: old,
    after: now,
    pairs: matchUnits(old, now, forms, entries),
    forms,
  };
  const sameness = new Sameness(sides);
  const review: Review = { sides, after: now, sameness, differences: new Map() };
  const open = openFiles(old, now);
  for (const { model } of open) {
    check();
    for (const unit of model.units.filter(isCompared)) {
      const paired = sides.pairs.before.get(unit);
      const found = paired === undefined ? null : compareUnits(sides, sameness, paired, unit);
      if (found !== null) add(review, declaredLater(sides, sameness, found) ?? found);
    }
  }
  const isOpen = (unit: FileUnit): boolean => {
    const home = now.homes.get(unit);
    return home !== undefined && open.has(home);
  };
  const others = [
    ...compareLoads(sides, now, sameness),
    ...compareLoaders(sides),
    ...compareCycles(sides),
    ...compareOrder(sides, check),
    ...compareClassNames(sides),
    ...compareMarks(sides),
    ...compareLive(sides),
    ...compareReadFiles(sides),
    ...compareMakers(sides, now, sameness, isOpen),
  ];
  for (const one of others) add(review, one);
  return review;
}

/** Runs when it is known which objects the uses take as a whole. */
export function addTables(review: Review): void {
  const { sides, sameness, after } = review;
  const { whole } = after.charging;
  for (const one of compareTables(sides, sameness, whole)) add(review, one);
  for (const one of compareTaken(sides, whole)) add(review, one);
  for (const one of compareStatics(sides, whole)) add(review, one);
  linkChanged(after);
}
