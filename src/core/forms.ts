import { nodesAt, staticKey } from './ast.ts';
import { canonicalOf } from './canonical.ts';
import type { Canonical } from './draft.ts';
import type { Linked } from './link.ts';
import type { LoadedFile } from './load.ts';
import type { FileModel, FileUnit } from './program.ts';
import { uncounted } from './uncounted.ts';
import { writtenName } from './written.ts';

/**
 * The names of members that are units of their own. They are left out of the canonical form, and
 * without them all objects would look the same.
 */
function claimedKeys(unit: FileUnit, claimed: ReadonlySet<unknown>): string {
  const table = unit.kind === 'binding' ? unit.parts[0] : undefined;
  if (table?.type !== 'ObjectExpression') return '';
  const inner = nodesAt(table, 'properties').filter((one) => claimed.has(one));
  return inner.map((one) => staticKey(one, 'key') ?? '').join(' ');
}

/** Writes canonical forms, each only once. */
export class Forms {
  readonly #known = new Map<FileUnit, Canonical>();
  readonly #texts = new Map<FileUnit, string>();
  readonly #homes: readonly ReadonlyMap<FileUnit, LoadedFile>[];

  constructor(...linked: readonly Linked[]) {
    this.#homes = linked.map(({ homes }) => homes);
  }

  /** The file that a unit is written in, in either version. */
  modelOf(unit: FileUnit): FileModel | null {
    for (const homes of this.#homes) {
      const home = homes.get(unit);
      if (home !== undefined) return home.model;
    }
    return null;
  }

  of(unit: FileUnit): Canonical {
    const known = this.#known.get(unit);
    if (known !== undefined) return known;
    const made = canonicalOf(unit, this.modelOf(unit)?.claimed ?? new Set());
    this.#known.set(unit, made);
    return made;
  }

  /** Two units with the same text do the same, as long as their free names lead to the same. */
  textOf(unit: FileUnit): string {
    const known = this.#texts.get(unit);
    if (known !== undefined) return known;
    const keys = claimedKeys(unit, this.modelOf(unit)?.claimed ?? new Set());
    const text = `${unit.kind} ${unit.member} ${keys}\n${this.of(unit).tokens.join('\n')}`;
    this.#texts.set(unit, text);
    return text;
  }

  /** The text with the free names in it. It tells `() => new A()` from `() => new B()`. */
  namedTextOf(unit: FileUnit): string {
    const names = [...this.of(unit).links.values()].map((link) => uncounted(writtenName(link)));
    return `${this.textOf(unit)}\n${names.join(' ')}`;
  }
}
