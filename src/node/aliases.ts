import type { PathAlias } from '../core/model.ts';
import type { FileIndex } from './files.ts';

/** Both bound the work of everybody who reads the aliases. Large monorepos have some hundred. */
const MOST_ALIASES = 5000;
const MOST_TARGETS = 500;

/**
 * Collects aliases. Only targets that exist count: a pattern that leads nowhere would make an
 * import of a package look like an import of a local file, and a use would be lost.
 */
export class AliasList {
  readonly #index: FileIndex;
  readonly #dependencies: ReadonlySet<string>;
  readonly #targets = new Map<string, Set<string>>();
  readonly #folders = new Set<string>();

  constructor(index: FileIndex, dependencies: ReadonlySet<string>) {
    this.#index = index;
    this.#dependencies = dependencies;
  }

  #exists(target: string): boolean {
    const star = target.indexOf('*');
    return star === -1
      ? this.#index.locate(target) !== null
      : this.#index.hasPrefix(target.slice(0, star));
  }

  add(pattern: string, target: string): void {
    if (!this.#exists(target)) return;
    if (!/^[^*]*[^*/]$|^[^*]+\*[^*]*$/.test(pattern)) return;
    if (pattern.includes('*') !== target.includes('*')) return;
    const known = this.#targets.get(pattern) ?? new Set();
    if (known.size >= MOST_TARGETS) return;
    if (known.size === 0 && this.#targets.size >= MOST_ALIASES) return;
    this.#targets.set(pattern, known.add(target));
  }

  /**
   * Adds what a folder offers when TypeScript looks for bare names in it. Names of dependencies
   * are left out, because at run time they mean the package.
   */
  addFolder(folder: string): void {
    if (this.#folders.has(folder)) return;
    this.#folders.add(folder);
    const prefix = folder === '' ? '' : `${folder}/`;
    for (const entry of this.#index.entries(folder)) {
      const isFolder = entry.endsWith('/');
      const name = isFolder ? entry.slice(0, -1) : entry.replace(/\.[^.]+$/, '');
      if (this.#dependencies.has(name)) continue;
      this.add(name, `${prefix}${isFolder ? name : entry}`);
      if (isFolder) this.add(`${name}/*`, `${prefix}${name}/*`);
    }
  }

  list(): readonly PathAlias[] {
    return [...this.#targets].map(([pattern, targets]) => ({ pattern, targets: [...targets] }));
  }
}
