import { type AstNode, isClass, isFunction, nameOf, nodeAt, nodesAt, staticKey } from './ast.ts';
import {
  COMMON_MEMBERS,
  GLOBAL_NAMES,
  GLOBAL_OBJECTS,
  isNodeModule,
  PLAIN_NAMES,
  PLAIN_RESULTS,
} from './builtins.ts';
import { heirValues } from './heirs.ts';
import { DATA, type Definition, isHolder, MISSING, UNKNOWN, type Value } from './holders.ts';
import { keyOf, literalOf } from './keys.ts';
import { infoOf, siteOf, variableOf } from './marks.ts';
import { allMembers, holderOf, isMaker, membersOf, moduleValues, siteMember } from './members.ts';
import { ANY } from './pattern.ts';
import type { FunctionInfo, ParamSource, RequireSite, Source, Variable } from './program.ts';
import { callValues, newValues } from './results.ts';
import { superValues, thisValues } from './self.ts';
import { unwrap } from './shapes.ts';
import { exportsOf, instancesOf, outsideValue, type World } from './world.ts';

const NONE: readonly Value[] = [];
const UNSURE: readonly Value[] = [UNKNOWN];
const PLAIN: readonly Value[] = [DATA];

type Evaluate = (world: World, node: AstNode) => readonly Value[];

/** Everything that an expression can stand for. A value that is not certain adds `unknown`. */
export function valuesOf(world: World, written: AstNode): readonly Value[] {
  const node = unwrap(written);
  if (isFunction(node) || isClass(node)) return [holderOf(world, node)];
  const evaluate = EVALUATE[node.type];
  return evaluate === undefined ? UNSURE : world.answers.find(node, () => evaluate(world, node));
}

/** What a member holds, given its definitions. */
export function definitionValues(
  world: World,
  definitions: readonly Definition[],
): readonly Value[] {
  return definitions.flatMap(({ value, accessor }) => {
    if (accessor === 'set') return NONE;
    const info = accessor === 'get' ? infoOf(value) : null;
    return info === null ? valuesOf(world, value) : resultsOf(world, info);
  });
}

/** What a function gives back. */
export function resultsOf(world: World, info: FunctionInfo): readonly Value[] {
  if (info.node.generator === true) return UNSURE;
  if (info.returns.length === 0) return PLAIN;
  return info.returns.flatMap((node) => valuesOf(world, node));
}

const IDENTIFIER: Evaluate = (world, node) => {
  const variable = variableOf(node);
  if (variable !== null) return variableValues(world, variable);
  const name = String(node.name);
  if (PLAIN_NAMES.has(name)) return PLAIN;
  return globalValues(world, name) ?? [outsideValue(world, 'builtin', name)];
};

/** What the packages themselves assign to a global name. Other code can assign it as well. */
function globalValues(world: World, name: string): readonly Value[] | null {
  const definitions = world.globals.get(name);
  return definitions === undefined ? null : [...definitionValues(world, definitions), UNKNOWN];
}

export function variableValues(world: World, variable: Variable): readonly Value[] {
  if (variable.sources.length === 0) {
    // The name exists in each CommonJS file, although nothing declares it.
    const isRequire = variable.name === 'require' && variable.scope.parent === null;
    return isRequire ? [outsideValue(world, 'builtin', 'require')] : PLAIN;
  }
  return world.answers.find(variable, () =>
    variable.sources.flatMap((source) => sourceValues(world, source)),
  );
}

function sourceValues(world: World, source: Source): readonly Value[] {
  switch (source.from) {
    case 'value':
      return follow(world, valuesOf(world, source.node), source.path);
    case 'function':
    case 'class':
      return [holderOf(world, source.node)];
    case 'import':
      return importValues(world, source.site, source.name);
    case 'param':
      return paramValues(world, source);
    case 'host':
      return source.name === 'module'
        ? [{ kind: 'host', module: source.module }]
        : [exportsOf(world, source.module)];
    case 'element':
      return follow(world, elementValues(world, source.node), source.path);
    default:
      return source.from === 'unknown' ? UNSURE : PLAIN;
  }
}

/** Walks from a value to the member that a pattern takes out of it. */
function follow(world: World, start: readonly Value[], path: readonly string[]): readonly Value[] {
  let values = start;
  for (const name of path) {
    values = name === ANY ? UNSURE : values.flatMap((one) => memberValues(world, one, name));
  }
  return values;
}

function elementValues(world: World, list: AstNode): readonly Value[] {
  const node = unwrap(list);
  if (node.type !== 'ArrayExpression') return UNSURE;
  return nodesAt(node, 'elements').flatMap((one) =>
    one.type === 'SpreadElement' ? UNSURE : valuesOf(world, one),
  );
}

/** The values bound to a parameter, when every call of the function is known. */
function paramValues(world: World, source: ParamSource): readonly Value[] {
  const { info, index, path } = source;
  if (info.frame === null || path.includes(ANY)) return UNSURE;
  const bound = info.calls.flatMap((args) => {
    const isMoved = args.slice(0, index + 1).some(({ type }) => type === 'SpreadElement');
    const node = args[index];
    if (isMoved) return UNSURE;
    return node === undefined ? PLAIN : valuesOf(world, node);
  });
  const values = follow(world, bound, path);
  return info.frame.kind === 'factory' ? [...values, UNKNOWN] : values;
}

export function importValues(world: World, site: RequireSite, name: string): readonly Value[] {
  if (name === '*') return siteValues(world, site);
  const { definitions, isOpen } = siteMember(world, site, name);
  const values = definitionValues(world, definitions);
  return isOpen && values.length === 0 ? [foreignValue(world, site, name)] : values;
}

/** What a name of a module gives that was not opened. `*` stands for the whole module. */
function foreignValue(world: World, site: RequireSite, name: string): Value {
  const target = world.program.targets.get(site);
  if (target?.to !== 'external') return target === undefined ? UNKNOWN : MISSING;
  const { specifier } = target;
  if (!isNodeModule(specifier)) {
    return outsideValue(world, 'external', name === '*' ? specifier : `${specifier}.${name}`);
  }
  const module = specifier.replace(/^node:/, '');
  // The default import of a Node module is the module itself.
  const isWhole = name === '*' || name === 'default';
  return outsideValue(world, 'builtin', isWhole ? module : `${module}.${name}`);
}

/** The value of a whole module. */
export function siteValues(world: World, site: RequireSite): readonly Value[] {
  const target = world.program.targets.get(site);
  if (target?.to !== 'file') return [foreignValue(world, site, '*')];
  return moduleValues(world, target.file.model.frame.module);
}

const MOST_NAMES = 4;

/** `a.b` for a value from outside. A loop such as `a = a.next || a.parent` must not go on forever. */
function extended(world: World, value: Extract<Value, { path: string }>, name: string): Value {
  const { kind, path } = value;
  return outsideValue(world, kind, path.split('.').length > MOST_NAMES ? path : `${path}.${name}`);
}

function builtinMember(world: World, path: string, name: string): Value {
  if (GLOBAL_OBJECTS.has(path)) {
    return GLOBAL_NAMES.has(name) ? outsideValue(world, 'builtin', name) : UNKNOWN;
  }
  // The caller decides what is in `arguments`.
  if (path === 'arguments') return UNKNOWN;
  if (name === 'default' && isNodeModule(path)) return outsideValue(world, 'builtin', path);
  if (path !== '') return extended(world, { kind: 'builtin', path }, name);
  // `error.cause` and `list[0]` are what somebody put there.
  return COMMON_MEMBERS.has(name) || PLAIN_RESULTS.has(name) ? DATA : UNKNOWN;
}

const LENGTHS = new Set(['length', 'size', 'byteLength']);
const CALLERS = new Set(['call', 'apply', 'bind']);

/** What a member of anything but a known object can be. */
function plainMember(world: World, value: Value, name: string): readonly Value[] {
  switch (value.kind) {
    case 'builtin': {
      const own = GLOBAL_OBJECTS.has(value.path) ? globalValues(world, name) : null;
      return own ?? [builtinMember(world, value.path, name)];
    }
    case 'external':
      return [extended(world, value, name)];
    case 'missing':
      return [value];
    case 'heirs':
      return heirValues(world, value, name);
    case 'host':
      if (name === 'require') return [outsideValue(world, 'builtin', name)];
      return name === 'exports' ? moduleValues(world, value.module) : PLAIN;
    default:
      return UNSURE;
  }
}

/** What `value.name` can be. */
export function memberValues(world: World, value: Value, name: string): readonly Value[] {
  if (LENGTHS.has(name)) return PLAIN;
  if (!isHolder(value)) return plainMember(world, value, name);
  if (isMaker(value) && CALLERS.has(name)) return [value];
  const { definitions, isOpen } = membersOf(world, value, name);
  const values = definitionValues(world, definitions);
  if (isMaker(value) && name === 'prototype') return [instancesOf(world, value), ...values];
  if (definitions.length > 0) return isOpen ? [...values, UNKNOWN] : values;
  // `__importDefault(a).default` is `a` itself when `a` was not marked as an ES module.
  return name === 'default' ? [value] : UNSURE;
}

const INDEX = /^\d+$/;

const MEMBER: Evaluate = (world, node) => {
  const object = nodeAt(node, 'object');
  if (object === null) return UNSURE;
  const name = staticKey(node, 'property') ?? keyOf(world, nodeAt(node, 'property'));
  const list = literalOf(object);
  if (list?.type === 'ArrayExpression' && (name === null || INDEX.test(name))) {
    return [...elementValues(world, list), UNKNOWN];
  }
  const values = valuesOf(world, object);
  if (name !== null) return values.flatMap((value) => memberValues(world, value, name));
  // Any member can be meant, and also one that was added later.
  const tables = values
    .filter(isHolder)
    .filter(({ kind }) => kind === 'object' || kind === 'module');
  const all = tables.flatMap((table) => definitionValues(world, allMembers(world, table)));
  return [...all, UNKNOWN];
};

const both =
  (...fields: readonly string[]): Evaluate =>
  (world, node) =>
    fields.flatMap((field) => {
      const part = nodeAt(node, field);
      return part === null ? NONE : valuesOf(world, part);
    });

const LOGICAL: Evaluate = (world, node) =>
  node.operator === '&&' ? both('right')(world, node) : both('left', 'right')(world, node);

const ASSIGNMENT: Evaluate = (world, node) => {
  const operator = String(node.operator);
  if (operator === '=' || operator === '&&=') return both('right')(world, node);
  return operator === '||=' || operator === '??=' ? both('left', 'right')(world, node) : PLAIN;
};

const SEQUENCE: Evaluate = (world, node) => {
  const last = nodesAt(node, 'expressions').at(-1);
  return last === undefined ? PLAIN : valuesOf(world, last);
};

const plain: Evaluate = () => PLAIN;

const EVALUATE: Readonly<Record<string, Evaluate>> = {
  ArrayExpression: plain,
  AssignmentExpression: ASSIGNMENT,
  AwaitExpression: both('argument'),
  BinaryExpression: plain,
  CallExpression: callValues,
  ConditionalExpression: both('consequent', 'alternate'),
  ExportAllDeclaration: (world, node) => sited(world, node),
  ExportNamedDeclaration: (world, node) => sited(world, node),
  Identifier: IDENTIFIER,
  ImportDeclaration: (world, node) => sited(world, node),
  ImportExpression: (world, node) => sited(world, node),
  JSXIdentifier: IDENTIFIER,
  Literal: plain,
  LogicalExpression: LOGICAL,
  MemberExpression: MEMBER,
  // `new.target` is a class that can be made far away. `import.meta` holds data.
  MetaProperty: (_, node) => (nameOf(node.meta) === 'new' ? UNSURE : PLAIN),
  NewExpression: newValues,
  ObjectExpression: (world, node) => [holderOf(world, node)],
  SequenceExpression: SEQUENCE,
  Super: superValues,
  TemplateLiteral: plain,
  ThisExpression: thisValues,
  UnaryExpression: plain,
  UpdateExpression: plain,
};

const sited: Evaluate = (world, node) => {
  const site = siteOf(node);
  return site === null ? UNSURE : siteValues(world, site);
};
