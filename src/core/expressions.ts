import { type AstNode, nameOf, nodeAt, nodesAt, pushChildren, staticKey, textOf } from './ast.ts';
import { GLOBAL_NAMES } from './builtins.ts';
import { addClass } from './classes.ts';
import { infoOf, variableOf } from './marks.ts';
import { liveBranch } from './mode.ts';
import { type At, inside, note, placeIn, type Role, type Scan } from './place.ts';
import type { FactKind, Source, Variable } from './program.ts';
import { addFunction, type Naming } from './units.ts';
import { holdIn } from './writes.ts';

const isPlainParam = (one: Source): boolean => one.from === 'param' && one.info.frame === null;

/** A variable that never holds anything from the package that is known here. */
const isInert = ({ unit, sources }: Variable): boolean =>
  unit === null &&
  sources.every((one) => one.from === 'data' || one.from === 'unknown' || isPlainParam(one));

export const scanIdentifier: Scan = (_, node, at) => {
  const variable = variableOf(node);
  const isPassed = at.role !== 'test' && at.role !== 'chain';
  if (isPassed && variable?.sources.some(isPlainParam) === true) {
    note(at.unit, 'param', node, at.handed);
  }
  const kind = FACTS[at.role];
  if (kind === undefined) return;
  if (variable === null ? GLOBAL_NAMES.has(nameOf(node) ?? '') : isInert(variable)) return;
  note(at.unit, kind, node, at.handed);
};

const FACTS: Readonly<Partial<Record<Role, FactKind>>> = {
  callee: 'call',
  test: 'base',
  value: 'value',
};

const COMPUTED: Readonly<Record<Exclude<Role, 'held'>, FactKind>> = {
  callee: 'computed_call',
  chain: 'computed_test',
  test: 'computed_test',
  value: 'computed',
};

const CALLERS = new Set(['call', 'apply', 'bind']);

export const scanMember: Scan = (_, node, at, push) => {
  const object = nodeAt(node, 'object');
  const key = nodeAt(node, 'property');
  const name = staticKey(node, 'property') ?? textOf(key);
  if (object === null || key === null) return;
  if (name === null) {
    if (at.role !== 'held') note(at.unit, COMPUTED[at.role], node);
    note(at.unit, 'coerce', key);
    push(object, at.as.test);
    push(key, at.as.test);
    return;
  }
  const kind = FACTS[at.role];
  if (kind !== undefined) note(at.unit, kind, node, at.handed);
  push(object, CALLERS.has(name) ? at.as.callee : at.as.chain);
};

export const scanFunction: Scan = (builder, node, at) => {
  const own = nameOf(node.id);
  const isDeclared = node.type === 'FunctionDeclaration';
  const naming = own !== null && (at.anonymous || isDeclared) ? inside(at, own, false) : at;
  const unit = addFunction(
    builder,
    node,
    { name: naming.name, anonymous: naming.anonymous },
    at.unit,
  );
  if (unit !== null && !isDeclared && at.role !== 'held') note(at.unit, 'inline', node, at.handed);
};

export const scanClass: Scan = (builder, node, at) => {
  const own = nameOf(node.id);
  const isDeclared = node.type === 'ClassDeclaration';
  const naming = own !== null && (at.anonymous || isDeclared) ? inside(at, own, false) : at;
  addClass(builder, node, naming.name, at.unit);
  if (!isDeclared && at.role !== 'held') note(at.unit, 'inline', node, at.handed);
  if (builder.classes.get(node)?.hasStaticBlock === true) note(at.unit, 'defined', node);
};

/** The name of a member of the object literal that stands at this place. */
function memberName(at: At, property: AstNode): Naming {
  const key = staticKey(property, 'key');
  const outer = at.anonymous ? `${at.unit.name}>` : `${at.name}.`;
  const suffix = property.kind === 'set' ? '=' : '';
  return { name: `${outer}${key ?? '[key]'}${suffix}`, anonymous: key === null };
}

export const scanObject: Scan = (builder, node, at, push) => {
  const role = at.role === 'held' ? 'held' : 'value';
  builder.literals.push(node);
  for (const property of nodesAt(node, 'properties')) {
    const isSpread = property.type === 'SpreadElement';
    const value = nodeAt(property, isSpread ? 'argument' : 'value');
    const key = nodeAt(property, 'key');
    if (property.computed === true && key !== null) {
      note(at.unit, 'coerce', key);
      push(key, at.as.test);
    }
    if (value === null || builder.claimed.has(property)) continue;
    const info = infoOf(value);
    if (info !== null) holdIn(info, property, node);
    push(value, placeIn(at.unit, memberName(at, property), role, at.handed));
  }
};

const LOOKS = new Set(['===', '!==', 'instanceof']);

/** `a == null` looks at the value alone, and `a == 'b'` makes a text of an object. */
const isEmptyTest = (operator: string, ...sides: readonly AstNode[]): boolean =>
  /^[!=]=$/.test(operator) &&
  sides.some(
    (one) => (one.type === 'Literal' && one.value === null) || nameOf(one) === 'undefined',
  );

export const scanBinary: Scan = (_, node, at, push) => {
  const operator = String(node.operator);
  const left = nodeAt(node, 'left');
  const right = nodeAt(node, 'right');
  if (left === null || right === null) return;
  if (operator === 'instanceof') note(at.unit, 'instance_test', right);
  else if (operator === 'in') {
    note(at.unit, 'names', right);
    note(at.unit, 'coerce', left);
  } else if (!LOOKS.has(operator) && !isEmptyTest(operator, left, right)) {
    note(at.unit, 'coerce', left);
    note(at.unit, 'coerce', right);
  }
  push(left, at.as.test);
  push(right, at.as.test);
};

export const scanLogical: Scan = (_, node, at, push) => {
  const left = nodeAt(node, 'left');
  const right = nodeAt(node, 'right');
  if (left === null || right === null) return;
  const live = liveBranch(node);
  if (live !== null) {
    for (const one of live) push(one, at);
    return;
  }
  const isAnd = node.operator === '&&';
  push(left, isAnd ? at.as.test : at);
  push(right, at);
};

export const scanConditional: Scan = (_, node, at, push) => {
  const live = liveBranch(node);
  if (live !== null) {
    for (const one of live) push(one, node.type === 'IfStatement' ? at.as.test : at);
    return;
  }
  const test = nodeAt(node, 'test');
  if (test !== null) push(test, at.as.test);
  for (const field of ['consequent', 'alternate']) {
    const branch = nodeAt(node, field);
    if (branch !== null) push(branch, node.type === 'IfStatement' ? at.as.test : at);
  }
};

export const scanSequence: Scan = (_, node, at, push) => {
  const list = nodesAt(node, 'expressions');
  list.forEach((one, index) => {
    push(one, index === list.length - 1 ? at : at.as.test);
  });
};

export const scanTemplate: Scan = (_, node, at, push) => {
  for (const one of nodesAt(node, 'expressions')) {
    note(at.unit, 'coerce', one);
    push(one, at.as.test);
  }
};

export const scanTagged: Scan = (_, node, at, push) => {
  const tag = nodeAt(node, 'tag');
  const quasi = nodeAt(node, 'quasi');
  if (tag !== null) push(tag, at.as.callee);
  for (const one of quasi === null ? [] : nodesAt(quasi, 'expressions')) {
    note(at.unit, 'coerce', one);
    push(one, at.as.value);
  }
};

export const scanUnary: Scan = (_, node, at, push) => {
  if (/^[+~-]$/.test(String(node.operator))) {
    const argument = nodeAt(node, 'argument');
    if (argument !== null) note(at.unit, 'coerce', argument);
  }
  pushChildren(node, at.as.test, push);
};

/** Adds a fact about the argument and passes it on as a value. */
export const scanArgument =
  (kind: FactKind | null, role: Role | null): Scan =>
  (_, node, at, push) => {
    const argument = nodeAt(node, 'argument');
    if (argument === null) return;
    if (kind !== null) note(at.unit, kind, argument);
    push(argument, role === null ? at : at.as[role]);
  };
