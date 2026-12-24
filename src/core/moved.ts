import type { Forms } from './forms.ts';
import type { FileUnit } from './program.ts';
import { uncounted } from './uncounted.ts';

export type Pair = readonly [before: FileUnit, after: FileUnit];

/** Shorter units, such as a single number, only move to another file with their name. */
const LONG_ENOUGH = 60;

/** A default export without a name gets the name of its file from bundlers. */
const defaultName = ({ file }: FileUnit): string =>
  `${(file.split('/').at(-1) ?? '').replace(/\.\w+$/, '')}_default`;

/** The name inside of a wrapped module: `parse` for `require_low>parse`. */
function innerName(unit: FileUnit): string {
  const name = unit.base.slice(unit.base.lastIndexOf('>') + 1);
  return name === 'exports.default' ? defaultName(unit) : name;
}

const plainName = (unit: FileUnit): string => uncounted(innerName(unit).split('.').at(-1) ?? '');

const isCounted = (name: string, other: string): boolean =>
  uncounted(name) === other || uncounted(other) === name;

/** The file of a unit, or the wrapped module inside of a bundle. */
const placeOf = (unit: FileUnit): string =>
  `${unit.file}#${unit.base.slice(0, unit.base.lastIndexOf('>') + 1)}`;

type Choose = (unit: FileUnit, others: readonly FileUnit[]) => FileUnit | undefined;

const byName: Choose = (unit, others) =>
  others.find((one) => one.base === unit.base) ??
  others.find((one) => innerName(one) === innerName(unit)) ??
  others.find((one) => isCounted(innerName(one), innerName(unit))) ??
  others.find((one) => plainName(one) === plainName(unit));

/** The only unit with this text and this name. Helpers of a compiler stand in many files. */
const onlyNamed: Choose = (unit, others) => {
  const [only, more] = others.filter((one) => innerName(one) === innerName(unit));
  return more === undefined ? only : undefined;
};

function append<K, T>(map: Map<K, T[]>, key: K, item: T): void {
  const list = map.get(key);
  if (list === undefined) map.set(key, [item]);
  else list.push(item);
}

/** Pairs units that moved to another file or got another name, but have the same text. */
export class Moved {
  readonly pairs: Pair[] = [];
  readonly #forms: Forms;
  readonly #open: Set<FileUnit>;
  readonly #left = new Map<string, Set<FileUnit>>();
  /** Where the units of each file went, with the number of units. */
  readonly #votes = new Map<string, Map<string, number>>();

  constructor(forms: Forms, before: readonly FileUnit[], after: readonly FileUnit[]) {
    this.#forms = forms;
    this.#open = new Set(before);
    for (const unit of after) {
      const text = forms.textOf(unit);
      this.#left.set(text, (this.#left.get(text) ?? new Set()).add(unit));
    }
    this.#pairOnly(before);
    this.#each(onlyNamed);
    this.#each((unit, others) => byName(unit, this.#near(unit, others)));
    this.#each((unit, others) => this.#near(unit, others)[0]);
    this.#each(byName);
    this.#each((unit, others) => (forms.textOf(unit).length > LONG_ENOUGH ? others[0] : undefined));
  }

  #take(unit: FileUnit, other: FileUnit): void {
    this.pairs.push([unit, other]);
    this.#open.delete(unit);
    this.#left.get(this.#forms.textOf(unit))?.delete(other);
    const votes = this.#votes.get(placeOf(unit)) ?? new Map<string, number>();
    votes.set(placeOf(other), (votes.get(placeOf(other)) ?? 0) + 1);
    this.#votes.set(placeOf(unit), votes);
  }

  #each(choose: Choose): void {
    for (const unit of this.#open) {
      const others = this.#left.get(this.#forms.textOf(unit));
      const found = others === undefined ? undefined : choose(unit, [...others]);
      if (found !== undefined) this.#take(unit, found);
    }
  }

  /** Long units with a text that only one unit has in each version. They show what moved where. */
  #pairOnly(before: readonly FileUnit[]): void {
    const texts = new Map<string, FileUnit[]>();
    for (const unit of before) append(texts, this.#forms.textOf(unit), unit);
    for (const [text, [unit, more]] of texts) {
      const others = [...(this.#left.get(text) ?? [])];
      const other = others.length === 1 ? others[0] : undefined;
      if (unit === undefined || more !== undefined || other === undefined) continue;
      if (text.length > LONG_ENOUGH || unit.file === other.file) this.#take(unit, other);
    }
  }

  /** Those of the units that are where most of the other units of the same file are now. */
  #near(unit: FileUnit, others: readonly FileUnit[]): readonly FileUnit[] {
    const votes = [...(this.#votes.get(placeOf(unit)) ?? [])];
    const [best] = votes.sort((a, b) => b[1] - a[1]);
    const place = best?.[0] ?? placeOf(unit);
    return others.filter((one) => placeOf(one) === place);
  }
}
