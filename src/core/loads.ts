import { type AstNode, nodeAt } from './ast.ts';
import { canonicalOf } from './canonical.ts';
import { bodyChange, compareLinks, type Difference, inOrder } from './compare.ts';
import type { Canonical } from './draft.ts';
import { loadEdges } from './edges.ts';
import { hasOutsideEffect, runsAtLoad } from './effects.ts';
import type { Connected, Linked } from './link.ts';
import { loadedOnly } from './loaders.ts';
import { siteOf } from './marks.ts';
import type { PackageFiles } from './model.ts';
import type { FileUnit } from './program.ts';
import type { ChangeKind } from './result.ts';
import type { Sameness, Sides } from './same.ts';

/** One statement that runs when a module is loaded. */
interface Statement {
  readonly unit: FileUnit;
  readonly node: AstNode;
  readonly form: Canonical;
}

interface LoadChange {
  readonly changes: Set<ChangeKind>;
  readonly names: Set<string>;
  before: number | null;
  after: number | null;
}

type Changes = Map<FileUnit, LoadChange>;

function statementsOf({ homes }: Linked, packageName: string): readonly Statement[] {
  return [...homes].flatMap(([unit, { pack, model }]) => {
    if (unit.kind !== 'load' || pack.name !== packageName) return [];
    return unit.parts.map((node) => ({
      unit,
      node,
      form: canonicalOf(unit, model.claimed, [node]),
    }));
  });
}

/**
 * New variables that are filled by a call and that nobody reads. The call still runs when the
 * module is loaded.
 */
function unreadBindings({ homes, edges }: Connected, sides: Sides, name: string): Statement[] {
  const read = new Set(
    [...edges].flatMap(([{ kind }, { to }]) => (kind === 'load' ? [] : [...to.keys()])),
  );
  return [...homes].flatMap(([unit, { pack, model }]) => {
    const node = unit.parts[0];
    if (node === undefined || !runsAtLoad(unit)) return [];
    if (pack.name !== name || read.has(unit) || sides.pairs.before.has(unit)) return [];
    return [{ unit: model.frame.load, node, form: sides.forms.of(unit) }];
  });
}

/**
 * The module of the user's view that brings a statement in: the nearest one that both versions
 * have, going up from the module that holds it.
 */
function carrierOf(
  unit: FileUnit,
  importers: ReadonlyMap<FileUnit, readonly FileUnit[]>,
  isShared: (unit: FileUnit) => boolean,
): FileUnit | null {
  const seen = new Set([unit]);
  for (const one of seen) {
    if (isShared(one)) return one;
    for (const next of importers.get(one) ?? []) seen.add(next);
  }
  return null;
}

function importersIn({ world }: Linked): ReadonlyMap<FileUnit, readonly FileUnit[]> {
  const importers = new Map<FileUnit, FileUnit[]>();
  for (const [from, list] of loadEdges(world.program)) {
    for (const to of list) importers.set(to, [...(importers.get(to) ?? []), from]);
  }
  return importers;
}

function changeOf(changes: Changes, unit: FileUnit): LoadChange {
  const known = changes.get(unit);
  if (known !== undefined) return known;
  const made: LoadChange = { changes: new Set(), names: new Set(), before: null, after: null };
  changes.set(unit, made);
  return made;
}

const packageIn = ({ world }: Linked, name: string): PackageFiles | undefined =>
  world.program.packages.find((one) => one.name === name);

const textOf = ({ form }: Statement): string => form.tokens.join('\n');

/** Statements of the old version that are not found again yet, by their text. */
function poolOf(statements: readonly Statement[]): Map<string, Statement[]> {
  const pool = new Map<string, Statement[]>();
  for (const one of statements) pool.set(textOf(one), [...(pool.get(textOf(one)) ?? []), one]);
  return pool;
}

/** Takes the statement of the old version that does the same, or the nearest one to it. */
function takeSame(
  pool: Map<string, Statement[]>,
  now: Statement,
  sameness: Sameness,
  isSameLoad: (old: Statement, now: Statement) => boolean,
): { readonly old: Statement; readonly found: ReturnType<typeof compareLinks> } | null {
  const list = pool.get(textOf(now)) ?? [];
  const compared = list.map((old) => ({
    old,
    found: compareLinks(sameness, old.form, now.form, now.form.tokens.length),
  }));
  const same = compared.filter(({ found }) => found.first === null);
  const best = same.find(({ old }) => isSameLoad(old, now)) ?? same[0] ?? compared[0];
  if (best === undefined) return null;
  list.splice(list.indexOf(best.old), 1);
  return best;
}

type Same = NonNullable<ReturnType<typeof takeSame>>;

function noteLinks(change: LoadChange, { old, found }: Same): void {
  for (const kind of found.changes) change.changes.add(kind);
  for (const name of found.names) change.names.add(name);
  change.before ??= lineOf(old);
}

const lineOf = ({ node }: Statement): number => node.loc.start.line;

type Importers = ReadonlyMap<FileUnit, readonly FileUnit[]>;

class LoadComparison {
  readonly #changes: Changes = new Map();
  readonly #sides: Sides;
  readonly #sameness: Sameness;
  readonly #old: Importers;
  readonly #now: Importers;

  constructor(sides: Sides, sameness: Sameness) {
    this.#sides = sides;
    this.#sameness = sameness;
    this.#old = importersIn(sides.before);
    this.#now = importersIn(sides.after);
  }

  compare(old: readonly Statement[], now: readonly Statement[]): void {
    const pool = poolOf(old);
    for (const one of now) this.#findAgain(one, pool);
    for (const one of [...pool.values()].flat()) this.#lose(one);
  }

  /**
   * A module that only one version loads counts when its statements do something outside of it.
   * When the other version has the same file, they have to do so for certain.
   */
  #isNoticed({ unit, node }: Statement, side: Linked, other: Linked): boolean {
    const home = side.homes.get(unit);
    if (home === undefined) return true;
    const { path, text } = home.model;
    return hasOutsideEffect(node, packageIn(other, home.pack.name)?.files.get(path) === text);
  }

  /** What another module does is compared by itself, unless its file is there and not loaded. */
  #isLoadedElsewhere({ node }: Statement): boolean {
    const { before, after } = this.#sides;
    const site = siteOf(node) ?? siteOf(nodeAt(node, 'expression') ?? node);
    const target = site === null ? undefined : before.world.program.targets.get(site);
    if (target?.to !== 'file') return false;
    const { pack, model } = target.file;
    const now = packageIn(after, pack.name);
    const isThere = now?.files.has(model.path) === true;
    return !isThere || this.#sides.pairs.after.has(model.frame.load);
  }

  /** Any file can stand for one that is gone, but `require('./b')` does not load `./a`. */
  #isSameLoad(old: Statement, now: Statement): boolean {
    const { before, after, pairs } = this.#sides;
    const loaded = loadedOnly(before.world, old.node);
    return loaded !== null && pairs.after.get(loaded) === loadedOnly(after.world, now.node);
  }

  #findAgain(now: Statement, pool: Map<string, Statement[]>): void {
    const same = takeSame(pool, now, this.#sameness, (one, other) => this.#isSameLoad(one, other));
    if (same !== null && same.found.first === null) return;
    const { pairs, before: old, after } = this.#sides;
    const { before } = pairs;
    if (!before.has(now.unit) && same === null && !this.#isNoticed(now, after, old)) return;
    const unit = carrierOf(now.unit, this.#now, (one) => before.has(one)) ?? now.unit;
    const change = changeOf(this.#changes, unit);
    if (unit === now.unit) change.after ??= lineOf(now);
    if (same === null) change.changes.add('body');
    else noteLinks(change, same);
  }

  #lose(old: Statement): void {
    const { pairs, before, after: now } = this.#sides;
    const { after } = pairs;
    if (this.#isLoadedElsewhere(old)) return;
    if (!after.has(old.unit) && !this.#isNoticed(old, before, now)) return;
    const unit = carrierOf(old.unit, this.#old, (one) => after.has(one));
    const paired = unit === null ? undefined : after.get(unit);
    if (paired === undefined) return;
    const change = changeOf(this.#changes, paired);
    change.changes.add('body');
    if (unit === old.unit) change.before ??= lineOf(old);
  }

  differences(): readonly Difference[] {
    const { before } = this.#sides.pairs;
    return [...this.#changes].map(([unit, change]) => ({
      ...bodyChange(before.get(unit) ?? null, unit, change.before ?? 1, change.after ?? 1),
      changes: inOrder(change.changes),
      names: [...change.names],
    }));
  }
}

/** Compares what runs while modules are loaded, statement by statement, across all files. */
export function compareLoads(
  sides: Sides,
  connected: Connected,
  sameness: Sameness,
): readonly Difference[] {
  const comparison = new LoadComparison(sides, sameness);
  for (const { name } of sides.after.world.program.packages) {
    const added = unreadBindings(connected, sides, name);
    comparison.compare(statementsOf(sides.before, name), [
      ...statementsOf(sides.after, name),
      ...added,
    ]);
  }
  return comparison.differences();
}
