/** Matches one name against a pattern with `*` and `?`. Never slower than length times length. */
function matchesName(pattern: string, name: string): boolean {
  let at = 0;
  let index = 0;
  let star = -1;
  let retry = 0;
  while (index < name.length) {
    if (pattern[at] === '*') {
      star = at;
      retry = index;
      at += 1;
    } else if (at < pattern.length && (pattern[at] === '?' || pattern[at] === name[index])) {
      at += 1;
      index += 1;
    } else if (star !== -1) {
      retry += 1;
      at = star + 1;
      index = retry;
    } else return false;
  }
  while (pattern[at] === '*') at += 1;
  return at === pattern.length;
}

const partsOf = (path: string): readonly string[] =>
  path.split('/').filter((part) => part !== '' && part !== '.');

/** Large repositories need some ten thousand steps. */
const MOST_STEPS = 20_000_000;

/** The patterns of a repository ask for more work than any real ones do. */
export class PatternLimit extends Error {
  constructor() {
    super('too many steps');
    this.name = 'PatternLimit';
  }
}

interface Rule {
  readonly index: number;
  readonly parts: readonly string[];
}

/**
 * Selects folders with a list of workspace patterns. The last pattern that matches a folder
 * decides, and one that starts with `!` leaves the folder out.
 */
export class FolderMatcher {
  readonly #excludes: readonly boolean[];
  /** Position of the last pattern for a folder that is written out. Some lists have thousands. */
  readonly #plain = new Map<string, number>();
  readonly #open: Rule[] = [];
  #steps = 0;

  constructor(patterns: readonly string[]) {
    this.#excludes = patterns.map((pattern) => pattern.startsWith('!'));
    for (const [index, pattern] of patterns.entries()) {
      const parts = partsOf(pattern.replace(/^!/, ''));
      if (/[*?]/.test(pattern)) this.#open.push({ index, parts });
      else this.#plain.set(parts.join('/'), index);
    }
  }

  #count(steps: number): void {
    this.#steps += steps;
    if (this.#steps > MOST_STEPS) throw new PatternLimit();
  }

  /** Follows all ways to read the pattern at once, as the offsets in the path they reached. */
  #matches(pattern: readonly string[], names: readonly string[]): boolean {
    let open: readonly number[] = [0];
    for (const part of pattern) {
      this.#count(1 + open.length);
      const [first = names.length] = open;
      if (part === '**') {
        open = Array.from({ length: names.length - first + 1 }, (_, more) => first + more);
        continue;
      }
      open = open.flatMap((at) => {
        const name = names[at];
        if (name === undefined) return [];
        this.#count(part.length + name.length);
        return matchesName(part, name) ? [at + 1] : [];
      });
      if (open.length === 0) return false;
    }
    return open.at(-1) === names.length;
  }

  /** Throws `PatternLimit` when the patterns cost too much. */
  selects(folder: string): boolean {
    const names = partsOf(folder);
    const plain = this.#plain.get(names.join('/')) ?? -1;
    const open = this.#open.findLast(({ index, parts }) => {
      this.#count(1);
      return index > plain && this.#matches(parts, names);
    });
    return this.#excludes[open?.index ?? plain] === false;
  }
}
