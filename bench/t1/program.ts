/** A small package as data, before it takes the form of one module system or bundler. */
import type { ChangeKind, Reach } from '../../src/core/result.ts';

/** How a body writes the name of something that may live in another module. */
export interface Writer {
  readonly call: (name: string) => string;
  readonly value: (name: string) => string;
}

export interface Declaration {
  readonly name: string;
  /** Name that other modules see. Null when only this module sees it. */
  readonly exported: string | null;
  /** Exported names of other modules, and names of this module, that the text writes. */
  readonly uses: readonly string[];
  readonly text: (at: Writer) => string;
}

export interface Reexport {
  readonly name: string;
  readonly as: string;
}

export interface Module {
  /** Path without its folder prefix, for example `tally.js`. */
  readonly file: string;
  readonly declarations: readonly Declaration[];
  readonly reexports: readonly Reexport[];
  /** Imports that are left out by mistake, so that the name does not resolve. */
  readonly forgotten: readonly string[];
}

export interface Program {
  readonly modules: readonly Module[];
  /** Names that the main entry exports, from the module that declares them. */
  readonly publics: readonly Reexport[];
}

/** One line of the user's file. `reach` is what the construction implies for it. */
export interface Line {
  readonly bind: string;
  readonly text: (at: (name: string) => string) => string;
  readonly reach: Exclude<Reach, 'unresolved'>;
}

export type ConsumerKind = 'direct' | 'hops' | 'untouched';

/** One change to a package, with everything that follows from it. */
export interface Plant {
  readonly before: Program;
  readonly after: Program;
  readonly consumers: Partial<Readonly<Record<ConsumerKind, readonly Line[]>>>;
  /**
   * Qualified names of the units that changed. Null when the behaviour of an export changed and
   * the specification does not say which unit stands for it.
   */
  readonly changed: readonly string[] | null;
  /** Set when the specification names the kind of change that must be reported. */
  readonly change: ChangeKind | null;
}

export type Style = 'function' | 'arrow';

/** A function with one numeric parameter unless `params` says otherwise. */
export function fn(
  style: Style,
  name: string,
  body: (at: Writer) => string,
  extra: Partial<Pick<Declaration, 'uses' | 'exported'>> & { readonly params?: string } = {},
): Declaration {
  const { uses = [], exported = name, params = 'n' } = extra;
  const head = style === 'arrow' ? `const ${name} = (${params}) =>` : `function ${name}(${params})`;
  const tail = style === 'arrow' ? ';' : '';
  return { name, exported, uses, text: (at) => `${head} {\n  ${body(at)}\n}${tail}` };
}

/** A declaration that is written as it stands. */
export function raw(
  name: string,
  text: string | ((at: Writer) => string),
  extra: Partial<Pick<Declaration, 'uses' | 'exported'>> = {},
): Declaration {
  const { uses = [], exported = name } = extra;
  return { name, exported, uses, text: typeof text === 'string' ? () => text : text };
}

export function moduleOf(
  file: string,
  declarations: readonly Declaration[],
  extra: Partial<Pick<Module, 'reexports' | 'forgotten'>> = {},
): Module {
  return { file, declarations, reexports: [], forgotten: [], ...extra };
}

/** Module that offers a name to others, whether it declares it or passes it on. */
export function ownerOf(modules: readonly Module[], name: string): Module | null {
  const offers = (one: Module): boolean =>
    one.declarations.some((item) => (item.exported ?? item.name) === name) ||
    one.reexports.some((item) => item.as === name);
  return modules.find(offers) ?? null;
}

/** The name in the declaring module, after every step of passing it on. */
export function finalName(modules: readonly Module[], name: string): string {
  const owner = ownerOf(modules, name);
  const passed = owner?.reexports.find((item) => item.as === name);
  if (passed !== undefined) return finalName(modules, passed.name);
  return owner?.declarations.find((item) => item.exported === name)?.name ?? name;
}
