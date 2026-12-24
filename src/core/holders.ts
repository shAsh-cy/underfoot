import type { AstNode } from './ast.ts';
import type { ClassInfo, FileUnit, ModuleShape } from './program.ts';

/** One value that a member can have. */
export interface Definition {
  readonly value: AstNode;
  /** The unit that holds the value when it is data. */
  readonly unit: FileUnit | null;
  readonly accessor: 'get' | 'set' | null;
  /** Assigned to an object that exists, so an inherited accessor still comes first. */
  readonly isWritten?: boolean;
  /** The code that assigns it, for an object that exists once. */
  readonly by?: FileUnit | null;
  /** The load unit decides whether it is assigned at all. */
  readonly isChosen?: boolean;
  /** A getter gives the value, so it is always the present one. */
  readonly isLive?: boolean;
  /** The literal that `Object.defineProperty` got, with the flags of the member. */
  readonly description?: AstNode | undefined;
  /** The expression of the name, when the name is not written down as it is. */
  readonly key?: AstNode | null;
}

/** Something that carries members: a literal, a function, a class, its instances, a module. */
export interface Holder {
  readonly kind: 'object' | 'function' | 'class' | 'instance' | 'module';
  readonly node: AstNode | null;
  readonly module: ModuleShape | null;
  readonly classInfo: ClassInfo | null;
  /** Data without a unit of its own belongs to this one. */
  readonly unit: FileUnit | null;
  /** The class or constructor function of instances. */
  readonly maker: Holder | null;
  readonly members: Map<string, Definition[]>;
  /** Members whose names are only known at run time. */
  readonly dynamic: Definition[];
  /** Expressions whose members are copied into this one. */
  readonly copies: AstNode[];
  /** Expressions that are the prototype of this one. */
  readonly bases: AstNode[];
  /** Classes whose instances are the prototype of these instances. */
  readonly parents: Holder[];
  /** True when a member can be added by code that was not read. */
  isOpen: boolean;
}

/** Any object that is derived from another one, or that members of it were copied into. */
export interface Heirs {
  readonly kind: 'heirs';
  readonly of: Holder;
  readonly takers: readonly Holder[];
}

export type Value =
  | Holder
  | Heirs
  /** A value of the language or of Node: its members never lead into the package. */
  | { readonly kind: 'builtin'; readonly path: string }
  /** Something from a package that was not opened. The path starts with the module name. */
  | { readonly kind: 'external'; readonly path: string }
  /** The function that esbuild makes of a CommonJS module. Calling it gives the exports. */
  | { readonly kind: 'wrapped'; readonly module: ModuleShape }
  /** The `module` object of a CommonJS module. */
  | { readonly kind: 'host'; readonly module: ModuleShape }
  /** A module or file that the package does not have. */
  | { readonly kind: 'missing' }
  | { readonly kind: 'unknown' };

export const MISSING: Value = { kind: 'missing' };
export const UNKNOWN: Value = { kind: 'unknown' };
/** Text, numbers, lists and the like. */
export const DATA: Value = { kind: 'builtin', path: '' };

const HOLDERS = new Set(['object', 'function', 'class', 'instance', 'module']);

export const isHolder = (value: Value): value is Holder => HOLDERS.has(value.kind);

/** True for a value that exists once. A class has many instances, and a function many literals. */
export const isShared = ({ kind, unit }: Holder): boolean =>
  kind !== 'instance' && (kind !== 'object' || unit !== null);

/** True when a value stands for one thing that every reader finds again. */
export const isFixedValue = (value: Value): boolean => {
  const holder = value.kind === 'heirs' ? value.of : value;
  return holder.kind === 'host' || (isHolder(holder) && isShared(holder));
};

export function createHolder(kind: Holder['kind'], fields: Partial<Holder>): Holder {
  return {
    kind,
    node: null,
    module: null,
    classInfo: null,
    unit: null,
    maker: null,
    members: new Map(),
    dynamic: [],
    copies: [],
    bases: [],
    parents: [],
    isOpen: false,
    ...fields,
  };
}

export function define(holder: Holder, name: string | null, definition: Definition): boolean {
  if (name === null) {
    if (holder.dynamic.some((one) => one.value === definition.value)) return false;
    holder.dynamic.push(definition);
    return true;
  }
  const known = holder.members.get(name);
  if (known === undefined) holder.members.set(name, [definition]);
  else if (known.some((one) => one.value === definition.value)) return false;
  else known.push(definition);
  return true;
}
