import type { AstNode } from './ast.ts';
import type { ImportMode } from './model.ts';
import type { UnitKind, UnreadableCause } from './result.ts';

/** One place that loads another module by a fixed name. */
export interface RequireSite {
  readonly specifier: string;
  readonly mode: ImportMode;
  /** The function around it. Null at module level. */
  readonly info: FunctionInfo | null;
  readonly line: number;
}

/** Where a variable gets a value from. */
export type Source =
  | { readonly from: 'value'; readonly node: AstNode; readonly path: readonly string[] }
  | { readonly from: 'function' | 'class'; readonly node: AstNode }
  | { readonly from: 'import'; readonly site: RequireSite; readonly name: string }
  | {
      readonly from: 'param';
      readonly info: FunctionInfo;
      readonly index: number;
      readonly path: readonly string[];
    }
  /** The variable of a `for..of` or `for..in` loop over this node. */
  | { readonly from: 'element' | 'key'; readonly node: AstNode; readonly path: readonly string[] }
  /** `exports` and `module` of a CommonJS module. */
  | { readonly from: 'host'; readonly module: ModuleShape; readonly name: string }
  /** A number or a text that code works out: `b` in `a += b`. Or no value at all. */
  | { readonly from: 'data'; readonly node: AstNode | null }
  | { readonly from: 'unknown' };

/** A parameter, or a part of one that a pattern takes out. */
export type ParamSource = Extract<Source, { readonly from: 'param' }>;

/** Code that assigns to a variable, apart from the unit that holds the value. */
export interface Writer {
  readonly by: FileUnit;
  /** The value is a number, a text or the like, so no other code has a part in it. */
  readonly isPlain: boolean;
}

export interface Variable {
  readonly name: string;
  readonly scope: Scope;
  readonly sources: Source[];
  readonly writers: Writer[];
  /** A function inside of the one that declares it reads it, so it lives on with that function. */
  isCaptured: boolean;
  /** The unit that holds the initial value, for a variable that lives as long as the module. */
  unit: FileUnit | null;
}

/** The function, field or static block that gives `this` its value. Null at module level. */
export type Home =
  | { readonly info: FunctionInfo; readonly member: null }
  /** `owner` is the class that holds the field. */
  | { readonly info: null; readonly member: AstNode; readonly owner: AstNode }
  | null;

export interface Scope {
  readonly parent: Scope | null;
  readonly names: Map<string, Variable>;
  /** Nearest function, arrows included. Null at module level. */
  readonly info: FunctionInfo | null;
  readonly home: Home;
  /** Nearest class. */
  readonly owner: AstNode | null;
  /** Where `var` and function declarations go. */
  readonly hoist: Scope;
}

export interface FunctionInfo {
  readonly node: AstNode;
  readonly parent: FunctionInfo | null;
  readonly returns: AstNode[];
  /** Arguments of the module-level calls, when every call is known. */
  readonly calls: (readonly AstNode[])[];
  /** The body reads `arguments`, so no parameter tells what happens to a value. */
  usesArguments: boolean;
  /** The list this callback is called for, element by element. */
  over: AstNode | null;
  /** Set when the body runs as part of loading the module. */
  frame: Frame | null;
  unit: FileUnit | null;
  /** The object a method is defined on, which is what `this` means inside it. */
  receiver: Receiver | null;
  /** Set when reading or assigning a member runs it. */
  accessor: 'get' | 'set' | null;
}

export type Receiver =
  | { readonly on: 'class'; readonly node: AstNode; readonly isStatic: boolean }
  /** The value of this expression, or the object literal itself. */
  | { readonly on: 'value'; readonly node: AstNode };

/** Code that runs once when a module is loaded: a file, a wrapper or a factory. */
export interface Frame {
  readonly kind: 'module' | 'inline' | 'wrapped' | 'factory';
  /** Put before the names of the units inside. */
  readonly prefix: string;
  /** Receives the statements that define nothing. */
  readonly load: FileUnit;
  /** The module whose `exports` this code fills. */
  readonly module: ModuleShape;
  readonly units: FileUnit[];
  /** The code stands under a condition or in a loop, so the load unit decides what it does. */
  readonly isChosen: boolean;
}

/** What one module exports, as written in the source. */
export interface ModuleShape {
  readonly esm: boolean;
  /** Set when compiled code marked itself as an ES module. */
  interop: boolean;
  /** `export { a as b }` and `export const b`. */
  readonly named: Map<string, ExportSource>;
  readonly stars: RequireSite[];
  /** Every value assigned to `module.exports`. */
  readonly assigned: AstNode[];
  /** The load unit decides which of them it is. */
  isChosen: boolean;
  readonly load: FileUnit;
  /** Stands for the list of exports, for code that reads the module as a table. */
  readonly table: FileUnit;
}

export type ExportSource =
  | { readonly from: 'variable'; readonly node: AstNode }
  /** `node` is the export statement, and `name` is `*` for the whole module. */
  | {
      readonly from: 'site';
      readonly site: RequireSite;
      readonly name: string;
      readonly node: AstNode;
    }
  | { readonly from: 'value'; readonly node: AstNode; readonly unit: FileUnit | null };

export type FactKind =
  /** The value is passed on, or called here. */
  | 'value'
  | 'call'
  /** What this call gives is called or passed on at once. */
  | 'result'
  /** A parameter is called, stored or passed on. Its value is not known here. */
  | 'param'
  /** Only a property of the value is used. */
  | 'base'
  | 'construct'
  /** An object is made, and the value goes on from here. */
  | 'made'
  /** A call that can give objects to code outside of the packages. */
  | 'handover'
  /** The value goes to code that does not show here: `<View />`, `yield row`, `throw failure`. */
  | 'given'
  | 'inline'
  /** A class with a block that runs when the class is defined. */
  | 'defined'
  /** `a[b]`, and whether the result is called here. */
  | 'computed'
  | 'computed_call'
  | 'computed_test'
  /** `key in a`: only the names of the members count. */
  | 'names'
  | 'load'
  | 'set'
  | 'coerce'
  | 'iterate'
  | 'await'
  /** What is inside of the value becomes a part of a text. */
  | 'joined'
  /** A name that a pattern takes out of a value that is not known. */
  | 'taken'
  /** `using a = b` ends with a call of a method of the value. */
  | 'dispose'
  | 'instance_test';

/** Where a value goes that is not called at the place where it is written. */
export type Handed =
  | { readonly to: 'caller' }
  | { readonly to: 'call'; readonly call: AstNode; readonly index: number };

export interface Fact {
  readonly kind: FactKind;
  readonly node: AstNode;
  readonly handed: Handed | null;
}

export interface FileUnit {
  readonly file: string;
  /** Qualified name without the file. */
  readonly name: string;
  /** The name without the number that tells units of one name apart. */
  readonly base: string;
  readonly label: string;
  readonly kind: UnitKind;
  /** The syntax that belongs to the unit. A binding can be filled by several statements. */
  readonly parts: AstNode[];
  readonly facts: Fact[];
  readonly info: FunctionInfo | null;
  /** The unit whose body holds this one. */
  readonly parent: FileUnit | null;
  /** The name comes from the position and not from the source. */
  readonly anonymous: boolean;
  /** Which member of the value the name gets, for `const { a: { b } } = value`. */
  readonly member: string;
  unreadable: { readonly cause: UnreadableCause; readonly line: number } | null;
}

/** True for the stand-in of a file that could not be parsed. Other causes leave the rest readable. */
export const isUnparsed = ({ unreadable }: FileUnit): boolean => unreadable?.cause === 'not_parsed';

/** One property that gets a value outside of a literal. */
export interface Write {
  readonly target: AstNode;
  readonly key: AstNode | string | null;
  readonly value: AstNode;
  readonly accessor: 'get' | 'set' | null;
  /** The unit that holds the value when it is data. */
  readonly unit: FileUnit | null;
  /** The unit in which the write happens. */
  readonly by: FileUnit;
  /** The load unit decides whether it happens. */
  readonly isChosen?: boolean;
  /** A getter gives the value, so it is always the present one. */
  readonly isLive?: boolean;
  /** The literal that `Object.defineProperty` got, with the flags of the member. */
  readonly description?: AstNode | undefined;
}

/** All members of `source` become members of `target`, or `source` becomes its prototype. */
export interface Copy {
  readonly target: AstNode;
  readonly source: AstNode;
  readonly inherits: boolean;
  readonly by: FileUnit;
}

export interface ClassMember {
  readonly key: AstNode | string | null;
  readonly value: AstNode;
  readonly accessor: 'get' | 'set' | null;
  readonly isStatic: boolean;
  readonly unit: FileUnit | null;
}

export interface ClassInfo {
  readonly node: AstNode;
  /** Holds the base class, computed keys and static blocks. */
  readonly unit: FileUnit;
  readonly members: readonly ClassMember[];
  readonly construct: FileUnit | null;
  /** Units of instance fields with data, which run with the constructor. */
  readonly fields: readonly FileUnit[];
  readonly hasStaticBlock: boolean;
}

export interface FileModel {
  readonly path: string;
  readonly text: string;
  readonly esm: boolean;
  readonly program: AstNode;
  readonly comments: readonly AstNode[];
  readonly frame: Frame;
  readonly units: readonly FileUnit[];
  readonly sites: readonly RequireSite[];
  readonly writes: readonly Write[];
  readonly copies: readonly Copy[];
  readonly classes: ReadonlyMap<AstNode, ClassInfo>;
  /** Units that hold the data of a property or of an object literal. */
  readonly holders: ReadonlyMap<AstNode, FileUnit>;
  /** Every object literal. */
  readonly literals: readonly AstNode[];
  /** Modules inside a bundle, by the call that wraps them. */
  readonly wrapped: ReadonlyMap<AstNode, ModuleShape>;
  /** Units of object literals whose members are units of their own. */
  readonly tables: ReadonlySet<FileUnit>;
  readonly claimed: ReadonlySet<AstNode>;
}
