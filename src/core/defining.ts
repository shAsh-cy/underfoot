import { type AstNode, nodeAt, nodesAt, staticKey } from './ast.ts';
import { argumentsOf, calleeName } from './shapes.ts';

export interface DefinedMember {
  readonly target: AstNode;
  readonly key: AstNode | string | null;
  readonly value: AstNode;
  readonly accessor: 'get' | 'set' | null;
  /** The literal `{ value: a, enumerable: true }` that says how the member behaves. */
  readonly description?: AstNode;
}

export interface DefinedCopy {
  readonly target: AstNode;
  readonly source: AstNode;
  readonly inherits: boolean;
}

/** What a call defines, for calls that exist only to define members. */
export interface Definition {
  readonly members: readonly DefinedMember[];
  readonly copies: readonly DefinedCopy[];
}

type Recognise = (args: readonly AstNode[]) => Definition | null;

const members = (list: readonly DefinedMember[]): Definition => ({ members: list, copies: [] });

const copies = (
  target: AstNode | undefined,
  sources: readonly AstNode[],
  inherits = false,
): Definition | null =>
  target === undefined || sources.length === 0
    ? null
    : { members: [], copies: sources.map((source) => ({ target, source, inherits })) };

/** `{ value: a }`, `{ get: b, set: c }` and `{ get() {} }`. */
function fromDescriptor(
  target: AstNode,
  key: AstNode | string,
  descriptor: AstNode,
): readonly DefinedMember[] {
  return nodesAt(descriptor, 'properties').flatMap((property): readonly DefinedMember[] => {
    const value = nodeAt(property, 'value');
    const name = staticKey(property, 'key');
    if (value === null) return [];
    const member = { target, key, value, description: descriptor };
    if (name === 'value') return [{ ...member, accessor: null }];
    return name === 'get' || name === 'set' ? [{ ...member, accessor: name }] : [];
  });
}

/** The expression `object.name`, which is not in the source. */
const memberOf = (object: AstNode, name: string): AstNode => ({
  ...object,
  type: 'MemberExpression',
  object,
  property: { ...object, type: 'Identifier', name, variable: undefined },
  computed: false,
});

/** What a description says that is made elsewhere: `const a = { value: b }`. */
function describe(
  target: AstNode,
  key: AstNode | string,
  descriptor: AstNode,
): readonly DefinedMember[] {
  if (descriptor.type === 'ObjectExpression') return fromDescriptor(target, key, descriptor);
  if (descriptor.type !== 'Identifier') return [{ target, key, value: descriptor, accessor: null }];
  return [
    { target, key, value: memberOf(descriptor, 'value'), accessor: null },
    { target, key, value: memberOf(descriptor, 'get'), accessor: 'get' },
    { target, key, value: memberOf(descriptor, 'set'), accessor: 'set' },
  ];
}

/** `{ enumerable: true }` alone changes a member that exists, so it defines nothing. */
const unlessEmpty = (definition: Definition): Definition | null =>
  definition.members.length + definition.copies.length === 0 ? null : definition;

const defineProperty: Recognise = ([target, key, descriptor]) =>
  target === undefined || key === undefined || descriptor === undefined
    ? null
    : unlessEmpty(members(describe(target, key, descriptor)));

/** `Object.defineProperties(a, { ...b, c: { value: d } })`, or a whole map from elsewhere. */
const defineProperties: Recognise = ([target, map]) => {
  if (target === undefined || map?.type !== 'ObjectExpression') {
    return copies(target, map === undefined ? [] : [map]);
  }
  const properties = nodesAt(map, 'properties');
  const isSpread = ({ type }: AstNode): boolean => type === 'SpreadElement';
  return unlessEmpty({
    members: properties.flatMap((property) => {
      const value = nodeAt(property, 'value');
      const key = staticKey(property, 'key') ?? nodeAt(property, 'key');
      return value === null || key === null ? [] : describe(target, key, value);
    }),
    copies: properties.filter(isSpread).flatMap((one) => {
      const source = nodeAt(one, 'argument');
      return source === null ? [] : [{ target, source, inherits: false }];
    }),
  });
};

const setField: Recognise = ([target, key, value]) =>
  target === undefined || key === undefined || value === undefined
    ? null
    : members([{ target, key, value, accessor: null }]);

/** esbuild: `__export(target, { a: () => b })`. */
const exportGetters: Recognise = ([target, map]) =>
  target === undefined || map?.type !== 'ObjectExpression'
    ? null
    : members(
        nodesAt(map, 'properties').flatMap((property) => {
          const value = nodeAt(property, 'value');
          const key = staticKey(property, 'key');
          return value === null || key === null ? [] : [{ target, key, value, accessor: 'get' }];
        }),
      );

/** TypeScript: `__createBinding(exports, source, "a", "b")`. */
const createBinding: Recognise = ([target, source, key, renamed]) => {
  if (target === undefined || source === undefined || key === undefined) return null;
  const value: AstNode = {
    ...key,
    type: 'MemberExpression',
    object: source,
    property: key,
    computed: true,
  };
  return members([{ target, key: renamed ?? key, value, accessor: null }]);
};

/** Babel: `_createClass(Foo, [{ key: "a", value: function a() {} }], statics)`. */
const createClass: Recognise = ([target, own, statics]) => {
  if (target === undefined) return null;
  const listed = (holder: AstNode, list: AstNode | undefined): readonly DefinedMember[] =>
    list?.type !== 'ArrayExpression'
      ? []
      : nodesAt(list, 'elements').flatMap((entry) => {
          const key = nodesAt(entry, 'properties').find((one) => staticKey(one, 'key') === 'key');
          const value = key === undefined ? null : nodeAt(key, 'value');
          return value === null ? [] : fromDescriptor(holder, value, entry);
        });
  return members([...listed(memberOf(target, 'prototype'), own), ...listed(target, statics)]);
};

const inherit: Recognise = ([target, base]) =>
  copies(target, base === undefined ? [] : [base], true);

const assign: Recognise = ([target, ...sources]) => copies(target, sources);

/** `__exportStar(source, exports)` has the target last. */
const exportStar: Recognise = ([source, target]) =>
  source === undefined ? null : copies(target, [source]);

const NOTHING: Definition = { members: [], copies: [] };

const RECOGNISED: Readonly<Record<string, Recognise>> = {
  'Object.assign': assign,
  'Object.defineProperties': defineProperties,
  'Object.defineProperty': defineProperty,
  'Object.freeze': () => NOTHING,
  'Object.setPrototypeOf': inherit,
  'Reflect.defineProperty': defineProperty,
  'Reflect.set': setField,
  __assign: assign,
  __copyProps: assign,
  __createBinding: createBinding,
  __export: exportGetters,
  __exportStar: exportStar,
  __extends: inherit,
  __name: () => NOTHING,
  __publicField: setField,
  __reExport: ([target, source]) => copies(target, source === undefined ? [] : [source]),
  __setModuleDefault: () => NOTHING,
  __spreadProps: assign,
  __spreadValues: assign,
  _createClass: createClass,
  _defineProperty: setField,
  _extends: assign,
  _inherits: inherit,
  _inheritsLoose: inherit,
  _objectSpread: assign,
  _objectSpreadProps: assign,
  _setPrototypeOf: inherit,
  inherits: inherit,
};

const ACCESSORS: ReadonlyMap<string | null, 'get' | 'set'> = new Map([
  ['__defineGetter__', 'get'],
  ['__defineSetter__', 'set'],
]);

/** `exports.__defineGetter__('a', function () {})`, the way before `Object.defineProperty`. */
function oldAccessor(call: AstNode): Definition | null {
  const callee = nodeAt(call, 'callee');
  const accessor = callee === null ? undefined : ACCESSORS.get(staticKey(callee, 'property'));
  const target = callee === null ? null : nodeAt(callee, 'object');
  const [key, value] = argumentsOf(call);
  if (accessor === undefined || target === null || value === undefined) return null;
  return members([{ target, key: key ?? null, value, accessor }]);
}

export function definitionOf(call: AstNode): Definition | null {
  if (call.type !== 'CallExpression') return null;
  const old = oldAccessor(call);
  if (old !== null) return old;
  const name = calleeName(call);
  return Object.hasOwn(RECOGNISED, name) ? (RECOGNISED[name]?.(argumentsOf(call)) ?? null) : null;
}
