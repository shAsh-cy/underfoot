import type { AstNode } from './ast.ts';
import { otherReceiver } from './detached.ts';
import type { Canonical } from './draft.ts';
import type { Linked } from './link.ts';
import { type FileUnit, isUnparsed } from './program.ts';
import type { ChangeKind } from './result.ts';
import type { Sameness, Sides } from './same.ts';
import { hasOtherMode } from './strict.ts';
import { writtenName } from './written.ts';

/** How one unit differs between the two versions. */
export interface Difference {
  /** Null when only the new version has the unit. */
  readonly before: FileUnit | null;
  readonly after: FileUnit;
  readonly changes: readonly ChangeKind[];
  readonly names: readonly string[];
  readonly beforeLine: number;
  readonly afterLine: number;
}

const ORDER: readonly ChangeKind[] = [
  'body',
  'now_resolves',
  'no_longer_resolves',
  'resolves_elsewhere',
];

export const inOrder = (changes: ReadonlySet<ChangeKind>): readonly ChangeKind[] =>
  ORDER.filter((one) => changes.has(one));

export const lineOf = (node: AstNode | undefined, unit: FileUnit): number =>
  node?.loc.start.line ?? unit.parts[0]?.loc.start.line ?? 1;

/** The first place where the text of two forms differs, or null. */
function firstDifferentToken(before: Canonical, after: Canonical): number | null {
  const count = Math.max(before.tokens.length, after.tokens.length);
  for (let index = 0; index < count; index += 1) {
    if (before.tokens[index] !== after.tokens[index]) return index;
  }
  return null;
}

const differentToken = ({ world }: Linked, before: Canonical, after: Canonical): number | null =>
  firstDifferentToken(before, after) ?? otherReceiver(world, before, after);

interface LinkChanges {
  readonly changes: Set<ChangeKind>;
  readonly names: Set<string>;
  first: number | null;
}

/** Compares what the free names of two forms lead to, as far as their text is the same. */
export function compareLinks(
  sameness: Sameness,
  before: Canonical,
  after: Canonical,
  end: number,
): LinkChanges {
  const found: LinkChanges = { changes: new Set(), names: new Set(), first: null };
  for (const [index, link] of before.links) {
    const other = after.links.get(index);
    if (index >= end || other === undefined) break;
    const change = sameness.linkChange(link, other);
    if (change === null) continue;
    found.first ??= index;
    found.changes.add(change);
    if (change !== 'body') found.names.add(writtenName(other));
  }
  return found;
}

/** A method that becomes a getter, or stops being static, can keep its text. */
const isSameMember = (old: FileUnit, now: FileUnit): boolean =>
  old.member === now.member && (old.info?.accessor ?? null) === (now.info?.accessor ?? null);

export function compareUnits(
  { before, after, forms }: Sides,
  sameness: Sameness,
  old: FileUnit,
  now: FileUnit,
): Difference | null {
  if (isUnparsed(old) || isUnparsed(now)) {
    const isSame = textAround(before, old) === textAround(after, now);
    return isSame ? null : bodyChange(old, now, 1, 1);
  }
  const [left, right] = [forms.of(old), forms.of(now)];
  const isOther = hasOtherMode([old, forms.modelOf(old)], [now, forms.modelOf(now)]);
  const token = isOther || !isSameMember(old, now) ? 0 : differentToken(after, left, right);
  const { changes, names, first } = compareLinks(sameness, left, right, token ?? Infinity);
  const at = first ?? token;
  if (at === null) return null;
  const lines = [lineAt(left, at, old), lineAt(right, at, now)] as const;
  const plain = bodyChange(old, now, ...lines);
  return token === null ? { ...plain, changes: inOrder(changes), names: [...names] } : plain;
}

/** One version can end where the other one goes on. The last line stands for the end. */
const lineAt = (form: Canonical, index: number, unit: FileUnit): number =>
  lineOf(form.nodes[index] ?? form.nodes.at(-1), unit);

export const bodyChange = (
  before: FileUnit | null,
  after: FileUnit,
  beforeLine: number,
  afterLine: number,
): Difference => ({ before, after, changes: ['body'], names: [], beforeLine, afterLine });

const textAround = ({ homes }: Linked, unit: FileUnit): string => homes.get(unit)?.model.text ?? '';
