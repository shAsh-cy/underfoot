import { type AstNode, nodeAt } from './ast.ts';
import type { Link } from './draft.ts';
import { pathOf } from './files.ts';
import type { Forms } from './forms.ts';
import { isHolder } from './holders.ts';
import type { Linked } from './link.ts';
import type { Pairs } from './match.ts';
import { targetOfInner, targetsOfMember, targetsOfName } from './meaning.ts';
import type { FileUnit, Variable } from './program.ts';
import type { ChangeKind } from './result.ts';
import { isGone, isUnit, isUnresolved, type Target } from './targets.ts';
import { Twins } from './twins.ts';
import { uncounted } from './uncounted.ts';
import { valuesOf } from './values.ts';
import { writtenName } from './written.ts';

export interface Sides {
  readonly before: Linked;
  readonly after: Linked;
  readonly pairs: Pairs;
  readonly forms: Forms;
}

/** Tells whether names, members and variables of two versions stand for the same thing. */
export class Sameness {
  readonly #sides: Sides;
  readonly #variables = new Map<Variable, Variable>();
  readonly #taken = new Set<Variable>();
  readonly #paths: ReadonlySet<string>;
  readonly #twins: Twins;

  constructor(sides: Sides) {
    this.#sides = sides;
    const files = [...sides.after.world.program.files.values()];
    this.#paths = new Set(files.map(pathOf));
    this.#twins = new Twins(sides, (before, after) => this.linkChange(before, after));
  }

  isSameUnit(before: FileUnit, after: FileUnit): boolean {
    if (this.#sides.pairs.after.get(before) === after) return true;
    if (before.kind !== 'load') return false;
    // The file is gone, for example because the new version is bundled into one.
    const home = this.#sides.before.homes.get(before);
    return home !== undefined && !this.#paths.has(pathOf(home));
  }

  /** Functions inside code that moved to another file are not paired, so their text decides. */
  isSameInner(before: FileUnit, after: FileUnit): boolean {
    const { pairs, forms } = this.#sides;
    if (pairs.after.has(before) || pairs.before.has(after)) return this.isSameUnit(before, after);
    return forms.textOf(before) === forms.textOf(after);
  }

  /** Variables that a function shares with the code around it, or that a module keeps. */
  isSameVariable(before: Variable, after: Variable): boolean {
    if (before === after) return true;
    const known = this.#variables.get(before);
    if (known !== undefined || this.#taken.has(after)) return known === after;
    const isSame = this.#byPlace(before, after) ?? this.#byName(before, after);
    if (!isSame) return false;
    this.#variables.set(before, after);
    this.#taken.add(after);
    return true;
  }

  /** Compares the places of two variables in functions whose code is the same. */
  #byPlace(before: Variable, after: Variable): boolean | null {
    const [old, now] = [before.scope.info?.unit, after.scope.info?.unit];
    if (old === undefined || old === null || now === undefined || now === null) return null;
    const { forms } = this.#sides;
    if (!this.isSameUnit(old, now) || forms.textOf(old) !== forms.textOf(now)) return null;
    const places = [forms.of(old).locals.indexOf(before), forms.of(now).locals.indexOf(after)];
    return places.includes(-1) ? null : places[0] === places[1];
  }

  #byName(before: Variable, after: Variable): boolean {
    if (before.name === after.name) return true;
    if (before.scope.names.has(after.name)) return false;
    return uncounted(before.name) === uncounted(after.name) || !after.scope.names.has(before.name);
  }

  isSameTarget(before: Target, after: Target): boolean {
    if (typeof before === 'string' || typeof after === 'string') return before === after;
    if (isUnit(before)) return isUnit(after) && this.isSameUnit(before, after);
    return !isUnit(after) && this.isSameVariable(before, after);
  }

  isSameList(before: readonly Target[], after: readonly Target[]): boolean {
    if (before.length !== after.length) return false;
    return before.every(
      (one) => after.includes(one) || after.some((other) => this.isSameTarget(one, other)),
    );
  }

  /** How the meaning of one place in the code differs, or null when it does not. */
  linkChange(before: Link, after: Link): ChangeKind | null {
    const worlds = [this.#sides.before.world, this.#sides.after.world] as const;
    if (before.to === 'inner') {
      const old = targetOfInner(worlds[0], before.node);
      const now = targetOfInner(worlds[1], after.node);
      return old === null || now === null || this.isSameInner(old, now) ? null : 'body';
    }
    if (before.to === 'member') {
      const old = targetsOfMember(worlds[0], before.node);
      const now = targetsOfMember(worlds[1], after.node);
      return old === null || now === null ? null : this.targetChange(old, now, true);
    }
    return this.#nameChange(before, after);
  }

  #nameChange(before: Link, after: Link): ChangeKind | null {
    const isSameName = uncounted(writtenName(before)) === uncounted(writtenName(after));
    const old = targetsOfName(this.#sides.before.world, before.node);
    const now = targetsOfName(this.#sides.after.world, after.node);
    const change = this.targetChange(old, now, isSameName);
    if (change === null) {
      const isSame = this.#haveSameOwner(before.node, after.node) && this.#haveSameOrder(old, now);
      return isSame ? null : 'body';
    }
    return this.#areTwins(old, now, before, after) ? null : change;
  }

  /** `a = isNew ? one : two` holds something else when `one` and `two` change places. */
  #haveSameOrder(before: readonly Target[], after: readonly Target[]): boolean {
    const isFixed = (one: Target): boolean => typeof one === 'string' || isUnit(one);
    const [old, now] = [before.filter(isFixed), after.filter(isFixed)];
    return old.every((one, index) => {
      const other = now[index];
      return other === undefined || this.isSameTarget(one, other);
    });
  }

  /** `A.run()` and `B.run()` can run the same inherited code, but not for the same `this`. */
  #haveSameOwner(before: AstNode, after: AstNode): boolean {
    const isMember = before.type === 'MemberExpression' && after.type === 'MemberExpression';
    const [old, now] = isMember
      ? [nodeAt(before, 'object'), nodeAt(after, 'object')]
      : [null, null];
    if (old === null || now === null) return true;
    const { world } = this.#sides.before;
    const owners = valuesOf(world, old).filter((one) => isHolder(one) && one.kind !== 'module');
    if (owners.length === 0) return true;
    return this.isSameList(targetsOfName(world, old), targetsOfName(this.#sides.after.world, now));
  }

  #areTwins(old: readonly Target[], now: readonly Target[], before: Link, after: Link): boolean {
    const [one, other] = [old[0], now[0]];
    if (old.length !== 1 || now.length !== 1 || one === undefined || other === undefined) {
      return false;
    }
    if (!isUnit(one) || !isUnit(other)) return false;
    return this.#twins.areTwins(one, other, [before.node, after.node]);
  }

  targetChange(
    before: readonly Target[],
    after: readonly Target[],
    isSameName: boolean,
  ): ChangeKind | null {
    if (this.isSameList(before, after)) return null;
    if (!isSameName) return 'body';
    const [wasLost, isLost] = [isUnresolved(before), isGone(before, after)];
    if (wasLost && isLost) return null;
    if (wasLost) return 'now_resolves';
    return isLost ? 'no_longer_resolves' : 'resolves_elsewhere';
  }
}
