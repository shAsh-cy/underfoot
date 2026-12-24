import { type AstNode, nodeAt } from './ast.ts';
import { canonicalOf } from './canonical.ts';
import { bodyChange, type Difference, inOrder, lineOf } from './compare.ts';
import type { Canonical, Link } from './draft.ts';
import { targetsOfName } from './meaning.ts';
import type { FileUnit } from './program.ts';
import type { ChangeKind } from './result.ts';
import type { Sameness, Sides } from './same.ts';
import { isUndeclared } from './shapes.ts';
import { isUnresolved } from './targets.ts';
import { uncounted } from './uncounted.ts';
import { writtenName } from './written.ts';

/** `a` in `a.b` when nothing declares it. */
function undeclaredRoot({ node }: Link): AstNode | null {
  const object = node.type === 'MemberExpression' ? nodeAt(node, 'object') : null;
  return object !== null && isUndeclared(object) ? object : null;
}

/**
 * How one place differs. Null when it does not, and undefined when the two places have more to
 * tell them apart than a declaration.
 */
function changeAt(
  { before, after }: Sides,
  sameness: Sameness,
  old: Link,
  now: Link,
): ChangeKind | null | undefined {
  const [root, other] = [undeclaredRoot(old), undeclaredRoot(now)];
  if (root === null && other === null) return sameness.linkChange(old, now);
  if (uncounted(writtenName(old)) !== uncounted(writtenName(now))) return undefined;
  if (root !== null && other !== null) return root.name === other.name ? null : undefined;
  const isFound = !isUnresolved(
    root === null ? targetsOfName(before.world, old.node) : targetsOfName(after.world, now.node),
  );
  if (!isFound) return undefined;
  return root === null ? 'no_longer_resolves' : 'now_resolves';
}

/** Both forms of a pair, with members of undeclared names written like members of a module. */
function looseForms({ forms }: Sides, units: readonly FileUnit[]): readonly Canonical[] | null {
  if (!units.some((unit) => forms.of(unit).nodes.some(isUndeclared))) return null;
  return units.map((unit) =>
    canonicalOf(unit, forms.modelOf(unit)?.claimed ?? new Set(), unit.parts, true),
  );
}

interface Place {
  readonly change: ChangeKind;
  readonly old: Link;
  readonly now: Link;
}

/** Every place where two forms with the same text differ. Null when a declaration cannot be why. */
function placesOf(
  sides: Sides,
  sameness: Sameness,
  old: Canonical,
  now: Canonical,
): readonly Place[] | null {
  const places: Place[] = [];
  for (const [index, link] of old.links) {
    const other = now.links.get(index);
    const change = other === undefined ? undefined : changeAt(sides, sameness, link, other);
    if (other === undefined || change === undefined) return null;
    if (change !== null) places.push({ change, old: link, now: other });
  }
  return places;
}

/**
 * TypeScript writes an imported name as `a_1.b`. When the line that declares `a_1` was forgotten,
 * the text looks like a member of some object, and in the next version like a name of a module.
 * The code is still the same, and only what the name leads to is new. Null when more differs.
 */
export function declaredLater(
  sides: Sides,
  sameness: Sameness,
  { before, after }: Difference,
): Difference | null {
  if (before === null || before.member !== after.member) return null;
  const [old, now] = looseForms(sides, [before, after]) ?? [];
  if (old === undefined || old.tokens.join('\n') !== now?.tokens.join('\n')) return null;
  const places = placesOf(sides, sameness, old, now) ?? [];
  const [first] = places;
  if (first === undefined) return null;
  const lines = [lineOf(first.old.node, before), lineOf(first.now.node, after)] as const;
  const named = places.filter(({ change }) => change !== 'body');
  return {
    ...bodyChange(before, after, ...lines),
    changes: inOrder(new Set(places.map(({ change }) => change))),
    names: [...new Set(named.map((place) => writtenName(place.now)))],
  };
}
