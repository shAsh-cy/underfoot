import { along, createRun } from './consumer-evaluate.ts';
import { type FileFacts, readFacts } from './consumer-facts.ts';
import { each, memberOf, NOTHING, type Run, type Values, type World } from './consumer-members.ts';
import { createResolver, type ResolveLocal } from './consumer-paths.ts';
import type { Cell, Source } from './consumer-scope.ts';
import { MOST_VALUES, union, type Value } from './consumer-values.ts';
import { isFunction } from './consumer-walk.ts';
import type { Consumer, ImportMode, SourceFile } from './model.ts';

type Files = Extract<Consumer, { kind: 'files' }>;

/** Rounds after which values are taken as they are. Real code settles in two to five. */
const MOST_ROUNDS = 40;
/** A path into the folder where packages are installed names the package behind it. */
const FOLDER = 'node_modules/';

const parsed = new WeakMap<SourceFile, { readonly facts: FileFacts | null }>();

/** Facts do not depend on the package, so that several packages share one parse. */
function factsFor(file: SourceFile): FileFacts | null {
  const known = parsed.get(file);
  if (known !== undefined) return known.facts;
  const facts = readFacts(file);
  parsed.set(file, { facts });
  return facts;
}

/** The part of the user's repository that has to do with one package. */
export class PackageWorld implements World {
  readonly run: Run;
  readonly #name: string;
  readonly #files: ReadonlyMap<string, SourceFile>;
  readonly #resolve: ResolveLocal;
  /** Aliases without the one that takes every name, which would hide the package. */
  readonly #resolveNamed: ResolveLocal;
  readonly #included = new Map<string, FileFacts>();
  readonly #values = new Map<Cell, Values>();
  /** Files whose exports are being looked up, so that circular `export *` ends. */
  readonly #open = new Set<string>();
  #isCut = false;

  constructor({ files, aliases }: Files, name: string) {
    const paths = new Set(files.map((file) => file.path));
    this.#name = name;
    this.#files = new Map(files.map((file) => [file.path, file]));
    this.#resolve = createResolver(paths, aliases);
    this.#resolveNamed = createResolver(
      paths,
      aliases.filter(({ pattern }) => pattern !== '*'),
    );
    this.run = createRun(this, () => {
      this.#isCut = true;
    });
  }

  /** Adds a file. False when it cannot be parsed. */
  include(path: string): boolean {
    const file = this.#files.get(path);
    const facts = file === undefined ? null : factsFor(file);
    if (facts !== null) this.#included.set(path, facts);
    return facts !== null;
  }

  has(path: string): boolean {
    return this.#included.has(path);
  }

  get included(): readonly FileFacts[] {
    return [...this.#included.values()];
  }

  factsOf(path: string): FileFacts | null {
    return this.#included.get(path) ?? null;
  }

  valuesOf(cell: Cell): Values {
    return this.#values.get(cell) ?? NOTHING;
  }

  localPath(from: string, specifier: string): string | null {
    return this.#resolve(from, specifier);
  }

  /** The specifier when it means the package, or null. */
  inPackage(from: string, written: string): string | null {
    const inside = written.lastIndexOf(FOLDER);
    const named = inside < 0 ? written : written.slice(inside + FOLDER.length);
    let end = named.length;
    // A pattern would start again at every slash, and code can hold a path of a million slashes.
    while (named[end - 1] === '/') end -= 1;
    const specifier = named.slice(0, end);
    if (specifier !== this.#name && !specifier.startsWith(`${this.#name}/`)) return null;
    return this.#resolveNamed(from, specifier) === null ? specifier : null;
  }

  imported(from: string, written: string, name: string, mode: ImportMode): Values {
    const specifier = this.inPackage(from, written);
    if (specifier !== null) {
      return [{ kind: 'entry', specifier, mode, members: name === '*' ? [] : [name] }];
    }
    const path = this.#resolve(from, written);
    if (path === null) return NOTHING;
    if (name !== '*') return this.exported(path, name);
    return union([{ kind: 'module', path }], this.#assigned(path, 'module.exports'));
  }

  exported(path: string, name: string): Values {
    const facts = this.#included.get(path);
    if (facts === undefined || this.#open.has(path)) return NOTHING;
    const cell = facts.exports.get(name);
    if (cell !== undefined) return this.valuesOf(cell);
    this.#open.add(path);
    const values = union(this.#fromCommon(path, name), this.#fromStars(facts, name));
    this.#open.delete(path);
    return values;
  }

  #assigned(path: string, name: string): Values {
    const cell = this.#included.get(path)?.module.cells.get(name);
    return cell === undefined ? NOTHING : this.valuesOf(cell);
  }

  #fromCommon(path: string, name: string): Values {
    const whole = this.#assigned(path, 'module.exports');
    if (name === 'default') return union(whole, this.#assigned(path, 'exports.default'));
    const named = union(
      this.#assigned(path, `exports.${name}`),
      this.#assigned(path, `module.exports.${name}`),
    );
    return union(
      named,
      each(whole, (value) => memberOf(this.run, value, name)),
    );
  }

  /** Files of the repository win, because what they export is known. */
  #fromStars({ path, stars }: FileFacts, name: string): Values {
    if (name === 'default') return NOTHING;
    const local = stars.filter((specifier) => this.inPackage(path, specifier) === null);
    const known = local.reduce<Values>(
      (all, specifier) => union(all, this.imported(path, specifier, name, 'import')),
      NOTHING,
    );
    if (known.length > 0) return known;
    return stars.reduce<Values>(
      (all, specifier) => union(all, this.imported(path, specifier, name, 'import')),
      NOTHING,
    );
  }

  #fromSource(source: Source, path: string): Values {
    if (source.from === 'flow') return along(this.run, source.base, source.path);
    return this.imported(path, source.specifier, source.imported, source.mode);
  }

  /** Lets values flow until nothing new arrives. Values are only added, so this ends. */
  settle(): void {
    let grew = true;
    for (let round = 0; grew && round < MOST_ROUNDS; round += 1) {
      grew = false;
      for (const { path, cells } of this.#included.values()) {
        for (const cell of cells) grew = this.#update(cell, path) || grew;
      }
    }
    if (grew) this.#isCut = true;
  }

  #update(cell: Cell, path: string): boolean {
    const known = this.valuesOf(cell);
    let values = known;
    for (const source of cell.sources) values = union(values, this.#fromSource(source, path));
    if (values === known) return false;
    this.#values.set(cell, values);
    return true;
  }

  /** True when a limit left something out, so that values can go where nothing shows it. */
  get isCut(): boolean {
    return this.#isCut || [...this.#values.values()].some(({ length }) => length >= MOST_VALUES);
  }

  /** Whether another file can get something of the package from this one. */
  provides(facts: FileFacts): boolean {
    const { path, exports, stars, module } = facts;
    if (stars.some((specifier) => this.#carriesStar(path, specifier))) return true;
    const assigned = [...module.cells].filter(([name]) =>
      /^(?:module\.)?exports\./.test(`${name}.`),
    );
    return [...exports.values(), ...assigned.map(([, cell]) => cell)].some((cell) =>
      this.valuesOf(cell).some((value) => this.#carries(value, 0)),
    );
  }

  #carriesStar(path: string, specifier: string): boolean {
    if (this.inPackage(path, specifier) !== null) return true;
    const target = this.#resolve(path, specifier);
    return target !== null && target !== path && this.#included.has(target);
  }

  #carries(value: Value, depth: number): boolean {
    if (value.kind === 'entry' || value.kind === 'outcome' || value.kind === 'promise') return true;
    if (value.kind === 'module') return this.#included.has(value.path);
    if (depth > 2 || isFunction(value.node)) return false;
    const inside = this.factsOf(value.scope.file)?.insides.get(value.node);
    if (inside === undefined) {
      return memberOf(this.run, value, '[]').some((one) => this.#carries(one, depth + 1));
    }
    const own = [...inside.cells.values()].flatMap((cell) => this.valuesOf(cell));
    return (
      own.some((one) => this.#carries(one, depth + 1)) ||
      memberOf(this.run, value, '').some((one) => this.#carries(one, depth + 1))
    );
  }
}
