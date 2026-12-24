import type { AstNode } from './ast.ts';
import { infoOf } from './marks.ts';
import type {
  ClassInfo,
  Copy,
  FileUnit,
  FunctionInfo,
  ModuleShape,
  Receiver,
  Write,
} from './program.ts';
import type { UnitKind } from './result.ts';

/** Collects what one file consists of while its syntax is read. */
export interface Builder {
  readonly file: string;
  readonly esm: boolean;
  readonly units: FileUnit[];
  readonly writes: Write[];
  readonly copies: Copy[];
  readonly classes: Map<AstNode, ClassInfo>;
  readonly holders: Map<AstNode, FileUnit>;
  readonly literals: AstNode[];
  readonly wrapped: Map<AstNode, ModuleShape>;
  readonly tables: Set<FileUnit>;
  /** Functions that set up a library when module-level code calls them. */
  readonly factories: Set<AstNode>;
  readonly taken: Map<string, number>;
  /** Syntax that belongs to another unit than the one around it. */
  readonly claimed: Set<AstNode>;
  /** Units whose parts have not been scanned yet. */
  readonly queue: FileUnit[];
}

export function createBuilder(file: string, esm: boolean): Builder {
  return {
    file,
    esm,
    units: [],
    writes: [],
    copies: [],
    classes: new Map(),
    holders: new Map(),
    literals: [],
    wrapped: new Map(),
    tables: new Set(),
    factories: new Set(),
    taken: new Map(),
    claimed: new Set(),
    queue: [],
  };
}

/** A name for a unit, and whether it only says where the unit stands. */
export interface Naming {
  readonly name: string;
  readonly anonymous: boolean;
  /** What tells two members of one name apart, for example `static`. */
  readonly member?: string;
}

interface UnitInput extends Naming {
  readonly kind: UnitKind;
  readonly parts: AstNode[];
  readonly info: FunctionInfo | null;
  readonly parent: FileUnit | null;
}

function fileStem(file: string): string {
  const parts = file.split('/');
  const stem = (parts.at(-1) ?? file).replace(/\.[^.]+$/, '');
  return stem === 'index' ? (parts.at(-2) ?? stem) : stem;
}

function ownName(file: string, name: string): string {
  const inner = name.slice(name.lastIndexOf('>') + 1);
  const short = inner.replace(/^exports\./, '').replace('.prototype.', '.');
  return short === 'exports' || short === 'default' ? fileStem(file) : short;
}

function labelOf(file: string, input: UnitInput): string {
  if (input.parts.length === 0) {
    return `${input.kind === 'load' ? 'load' : 'exports of'} ${file.split('/').at(-1) ?? file}`;
  }
  if (input.anonymous) {
    const outer = input.parent?.label ?? fileStem(file);
    return outer.startsWith('callback in ') ? outer : `callback in ${outer}`;
  }
  const own = ownName(file, input.name);
  if (input.kind === 'binding') return own;
  if (own.endsWith('.constructor')) return `new ${own.slice(0, -'.constructor'.length)}()`;
  return own.endsWith('=') ? `set ${own.slice(0, -1)}` : `${own}()`;
}

/** Adds a unit under a name that is unique in the file. */
export function addUnit(builder: Builder, input: UnitInput): FileUnit {
  const count = (builder.taken.get(input.name) ?? 0) + 1;
  builder.taken.set(input.name, count);
  const unit: FileUnit = {
    file: builder.file,
    name: count === 1 ? input.name : `${input.name}~${count}`,
    base: input.name,
    label: labelOf(builder.file, input),
    kind: input.kind,
    parts: input.parts,
    facts: [],
    info: input.info,
    parent: input.parent,
    anonymous: input.anonymous,
    member: input.member ?? '',
    unreadable: null,
  };
  builder.units.push(unit);
  builder.queue.push(unit);
  return unit;
}

/** Joins the name of a unit and the name of something inside it. */
export const nameInside = (outer: string, inner: string): string =>
  outer === '' ? inner : `${outer}>${inner}`;

/** Makes a unit of a function, unless its body runs as part of the module. */
export function addFunction(
  builder: Builder,
  node: AstNode,
  naming: Naming,
  parent: FileUnit | null,
  receiver: Receiver | null = null,
): FileUnit | null {
  const info = infoOf(node);
  if (info === null || info.frame !== null) return null;
  if (info.receiver === null && node.type !== 'ArrowFunctionExpression') info.receiver = receiver;
  info.unit ??= addUnit(builder, { ...naming, kind: 'function', parts: [node], info, parent });
  return info.unit;
}
