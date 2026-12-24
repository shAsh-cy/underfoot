import type { AstNode } from './ast.ts';
import type { ImportMode } from './model.ts';

/** The whole value that a declaration or an assignment takes apart. */
export type Base =
  | { readonly kind: 'expression'; readonly node: AstNode; readonly scope: Scope }
  /** A parameter of a function that is handed to this call. */
  | { readonly kind: 'callback'; readonly call: AstNode; readonly scope: Scope }
  /** The code states a type for the value. */
  | { readonly kind: 'annotation'; readonly type: AstNode; readonly scope: Scope };

/** Where a value comes from. Several sources mean that it can be any of them. */
export type Source =
  | {
      readonly from: 'import';
      readonly specifier: string;
      /** Name in the other module, or `*` for all of it. */
      readonly imported: string;
      readonly mode: ImportMode;
    }
  /** The path holds the properties that destructuring takes. */
  | { readonly from: 'flow'; readonly base: Base; readonly path: readonly string[] };

/** Something that holds values: a variable, a property that is assigned, the result of a function. */
export interface Cell {
  readonly sources: Source[];
}

export interface Scope {
  readonly kind: 'module' | 'function' | 'class' | 'block';
  readonly parent: Scope | null;
  readonly file: string;
  readonly node: AstNode;
  /** False for a function with a `this` of its own that is not a method. */
  readonly keepsThis: boolean;
  /** Variables, and assigned properties under names such as `this.cache` or `exports.a`. */
  readonly cells: Map<string, Cell>;
}

/** A step to one element of a list, or to a property whose name is not written down. */
export const ANY = '[]';

export function createScope(
  kind: Scope['kind'],
  parent: Scope | null,
  file: string,
  node: AstNode,
  keepsThis = true,
): Scope {
  return { kind, parent, file, node, keepsThis, cells: new Map() };
}

export function cellIn(scope: Scope, name: string): Cell {
  const known = scope.cells.get(name);
  if (known !== undefined) return known;
  const cell: Cell = { sources: [] };
  scope.cells.set(name, cell);
  return cell;
}

/** The scope that declares a name, or null for a global. */
export function scopeOf(scope: Scope, name: string): Scope | null {
  let current: Scope | null = scope;
  while (current !== null && !current.cells.has(name)) current = current.parent;
  return current;
}

export function lookup(scope: Scope, name: string): Cell | null {
  return scopeOf(scope, name)?.cells.get(name) ?? null;
}

/** A private field belongs to a class around the code, on whatever object it is read. */
export const privateCell = (scope: Scope, name: string): Cell | null =>
  lookup(scope, `this.${name}`);

/** The scope where `var` lands. */
export function functionScope(scope: Scope): Scope {
  let current = scope;
  while (current.kind === 'block' && current.parent !== null) current = current.parent;
  return current;
}

export function moduleScope(scope: Scope): Scope {
  let current = scope;
  while (current.parent !== null) current = current.parent;
  return current;
}

/** Under this name a function keeps the objects that it is called on, apart from its class. */
export const SELF = 'this';

/** Everything that `this` is known to be from the way in which functions are handed on. */
export function selfCells(scope: Scope): readonly Cell[] {
  const cells: Cell[] = [];
  let current: Scope | null = scope;
  while (current !== null && current.kind !== 'class') {
    const cell = current.cells.get(SELF);
    if (cell !== undefined) cells.push(cell);
    if (!current.keepsThis) break;
    current = current.parent;
  }
  return cells;
}

/** The class that `this` belongs to, or the module when there is none. */
export function thisScope(scope: Scope): Scope {
  let current = scope;
  while (current.parent !== null && current.kind !== 'class' && current.keepsThis) {
    current = current.parent;
  }
  return current.kind === 'class' ? current : moduleScope(current);
}
