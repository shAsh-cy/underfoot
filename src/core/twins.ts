import type { AstNode } from './ast.ts';
import type { Link } from './draft.ts';
import type { Holder } from './holders.ts';
import { variableOf } from './marks.ts';
import type { Pair } from './moved.ts';
import type { FileUnit } from './program.ts';
import type { ChangeKind } from './result.ts';
import type { Sides } from './same.ts';
import { instancesOf, type World } from './world.ts';

/** Syntax that makes something with an identity or a state, so that a copy is not the same. */
const MAKES =
  /^(?:ArrayExpression|Assignment|Await|CallExpression|Class|NewExpression|TaggedTemplate|Update|Yield|class|claimed|function|object|\/.*\/[a-z]*[gy])/;

const isBare = ({ members, dynamic, copies }: Holder): boolean =>
  members.size + dynamic.length + copies.length === 0;

/** True for a function that nothing was attached to. */
function isPlainFunction(world: World, { parts }: FileUnit): boolean {
  const holder = parts[0] === undefined ? undefined : world.holders.get(parts[0]);
  return holder === undefined || (isBare(holder) && isBare(instancesOf(world, holder)));
}

/** True for a name that never gets a second value. */
const isFixed = (node: AstNode): boolean => variableOf(node)?.sources.length === 1;

/**
 * Finds functions and constants that are written several times with the same text. Bundles are full
 * of them, and code that uses another one than before does the same.
 */
export class Twins {
  readonly #sides: Sides;
  readonly #linkChange: (before: Link, after: Link) => ChangeKind | null;
  /** Pairs that are taken for twins until a difference shows, because functions call each other. */
  readonly #assumed: Pair[] = [];
  readonly #others = new Map<FileUnit, Set<FileUnit>>();

  constructor(sides: Sides, linkChange: (before: Link, after: Link) => ChangeKind | null) {
    this.#sides = sides;
    this.#linkChange = linkChange;
  }

  /** `before` and `after` are what two names lead to. */
  areTwins(before: FileUnit, after: FileUnit, names: readonly [AstNode, AstNode]): boolean {
    if (before.kind !== after.kind || this.#others.get(before)?.has(after)) return false;
    const { forms } = this.#sides;
    if (forms.textOf(before) !== forms.textOf(after)) return false;
    if (!this.#hasNoState(before, after, names)) return false;
    if (this.#assumed.some(([old, now]) => old === before && now === after)) return true;
    const count = this.#assumed.push([before, after]);
    if (this.#haveSameLinks(before, after)) return true;
    this.#assumed.length = count - 1;
    this.#others.set(before, (this.#others.get(before) ?? new Set()).add(after));
    return false;
  }

  #hasNoState(before: FileUnit, after: FileUnit, names: readonly [AstNode, AstNode]): boolean {
    if (before.kind === 'function') {
      const { before: old, after: now } = this.#sides;
      return isPlainFunction(old.world, before) && isPlainFunction(now.world, after);
    }
    if (before.kind !== 'binding' || !names.every(isFixed)) return false;
    return !this.#sides.forms.of(before).tokens.some((token) => MAKES.test(token));
  }

  #haveSameLinks(before: FileUnit, after: FileUnit): boolean {
    const { forms } = this.#sides;
    const links = forms.of(after).links;
    return [...forms.of(before).links].every(([index, link]) => {
      const other = links.get(index);
      return other !== undefined && this.#linkChange(link, other) === null;
    });
  }
}
