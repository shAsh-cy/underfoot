import { type AstNode, isClass, isFunction, nameOf, nodeAt, nodesAt } from './ast.ts';
import { type Bill, charge, isFirst, type Use } from './bill.ts';
import { boundTo, isGivenAt } from './called.ts';
import { chargeConstruct, chargeFunction } from './construct.ts';
import { type Kept, spreadOf, toKept } from './given.ts';
import { type Definition, isHolder } from './holders.ts';
import { chargeMember, chargeStep, chargeWhole } from './lookup.ts';
import { infoOf, unitOfCode, variableOf } from './marks.ts';
import { holderOf, siteMember } from './members.ts';
import { chargeCallResult, chargeModule, chargeSite, isBound } from './outcome.ts';
import { isLasting } from './owned.ts';
import type { ParamSource, Source, Variable } from './program.ts';
import type { Grade } from './result.ts';
import { isPlainData, unwrap } from './shapes.ts';
import { valuesOf } from './values.ts';

/** Expressions that only pass a value on. What runs in other expressions is charged in place. */
export const PASSING: Readonly<Record<string, readonly string[]>> = {
  AssignmentExpression: ['right'],
  AwaitExpression: ['argument'],
  ConditionalExpression: ['consequent', 'alternate'],
  LogicalExpression: ['left', 'right'],
};

type Charge = (bill: Bill, node: AstNode, grade: Grade, use: Use) => void;

const chargeName: Charge = (bill, node, grade, use) => {
  const variable = variableOf(node);
  if (variable !== null) chargeVariable(bill, variable, grade, use);
  else chargeGlobal(bill, nameOf(node) ?? '', use);
};

/** Globals that the packages set themselves. Other code can replace them, so nothing is exact. */
export function chargeGlobal(bill: Bill, name: string, use: Use): void {
  const definitions = bill.charging.world.globals.get(name) ?? [];
  for (const one of definitions) chargeDefinition(bill, one, 'name', use);
}

const chargeLast: Charge = (bill, node, grade, use) => {
  const last = nodesAt(node, 'expressions').at(-1);
  if (last !== undefined) chargeValue(bill, last, grade, use);
};

const CHARGES: Readonly<Record<string, Charge>> = {
  CallExpression: chargeCallResult,
  Identifier: chargeName,
  ImportExpression: chargeSite,
  JSXIdentifier: chargeName,
  MemberExpression: chargeMember,
  SequenceExpression: chargeLast,
};

/** Charges the units that a value leads to. */
export function chargeValue(bill: Bill, written: AstNode, grade: Grade, use: Use): void {
  const node = unwrap(written);
  if (!isFirst(bill, node, grade, use)) return;
  const special = CHARGES[node.type];
  if (special !== undefined) special(bill, node, grade, use);
  else if (use !== 'base') chargeCreated(bill, node, grade);
  for (const field of PASSING[node.type] ?? []) {
    const part = nodeAt(node, field);
    if (part !== null) chargeValue(bill, part, grade, use);
  }
}

function chargeCreated(bill: Bill, node: AstNode, grade: Grade): void {
  if (isFunction(node)) chargeFunction(bill, node, grade);
  else if (isClass(node)) chargeConstruct(bill, [holderOf(bill.charging.world, node)], grade);
  else if (node.type === 'ObjectExpression') {
    chargeWhole(bill, holderOf(bill.charging.world, node), grade);
  } else if (node.type === 'NewExpression' && grade === 'name') {
    for (const one of valuesOf(bill.charging.world, node)) if (isHolder(one)) bill.made.add(one);
  }
}

/** Syntax that gives a value which cannot be called. */
const DATA = new Set([
  'ArrayExpression',
  'BinaryExpression',
  'Literal',
  'ObjectExpression',
  'TemplateLiteral',
  'UnaryExpression',
  'UpdateExpression',
]);

/** What a member holds, or what its getter gives. */
function chargeContent(bill: Bill, { value, accessor }: Definition, grade: Grade, use: Use): void {
  const info = accessor === 'get' ? infoOf(value) : null;
  if (info !== null) {
    charge(bill, info.unit, grade);
    for (const node of info.returns) chargeValue(bill, node, grade, use);
    return;
  }
  chargeValue(bill, value, grade, use);
}

/**
 * Leads to the code that assigns a member. A value that is made while the module is loaded and
 * has no unit of its own is part of the load unit.
 */
function chargeAssignment(bill: Bill, definition: Definition, use: Use): void {
  const { value, unit, by = null, isChosen = false } = definition;
  if (by?.kind === 'function') (isPlainData(value) ? bill.setters : bill.fillers).add(by);
  if (by?.kind !== 'load') return;
  if (isChosen) bill.setters.add(by);
  if (unit !== null || !BARE.test(value.type)) return;
  bill.setters.add(by);
  if (!isBound(bill.charging.world, value)) chargeKept(bill, toKept(value), use);
}

/** Charges what one definition of a member holds. */
export function chargeDefinition(bill: Bill, definition: Definition, grade: Grade, use: Use): void {
  const { value, unit, accessor, key = null } = definition;
  if (use === 'call' && DATA.has(value.type)) return;
  if (accessor === 'set') {
    // The scan of the user's code does not tell a member that is read from one that is set.
    if (bill.isUser && use !== 'base') charge(bill, unitOfCode(value), 'name');
    return;
  }
  charge(bill, unit, grade);
  noteFillers(bill, value);
  chargeAssignment(bill, definition, use);
  if (key !== null) chargeValue(bill, key, grade, 'value');
  chargeContent(bill, definition, grade, use);
}

/** Code that assigns to a variable which lives on. */
function noteWriters(bill: Bill, variable: Variable): void {
  if (variable.writers.length === 0 || !isLasting(variable)) return;
  for (const { by, isPlain } of variable.writers) {
    if (by.kind === 'load' || (isPlain && by.kind === 'function')) bill.setters.add(by);
    else if (by.kind === 'function') bill.fillers.add(by);
    else charge(bill, by, 'name');
  }
}

function chargeVariable(bill: Bill, variable: Variable, grade: Grade, use: Use): void {
  if (!isFirst(bill, variable, grade, use) || (use === 'call' && isData(variable))) return;
  if (use !== 'base' || !isTable(variable)) charge(bill, variable.unit, grade);
  noteFillers(bill, variable);
  noteWriters(bill, variable);
  for (const source of variable.sources) CHARGE_SOURCE[source.from]?.(bill, source, grade, use);
}

/** A variable that only ever holds something which cannot be called. */
const isData = ({ sources }: Variable): boolean =>
  sources.length > 0 &&
  sources.every((one) => one.from === 'value' && one.path.length === 0 && DATA.has(one.node.type));

/**
 * Members of an object literal have units of their own, so reading one leaves out the rest. What
 * stands in `{ ...{ a: make(b) } }` belongs to the variable.
 */
function isTable(variable: Variable): boolean {
  const source = variable.sources.length === 1 ? variable.sources[0] : undefined;
  if (source?.from !== 'value' || source.path.length > 0) return false;
  const node = unwrap(source.node);
  const spread = nodesAt(node, 'properties').flatMap((one) => nodeAt(one, 'argument') ?? []);
  return node.type === 'ObjectExpression' && spread.every(({ type }) => NAMES.has(type));
}

const NAMES = new Set(['Identifier', 'MemberExpression']);

type ChargeSource = (bill: Bill, source: Source, grade: Grade, use: Use) => void;

const chargeLiteral: ChargeSource = (bill, source, grade, use) => {
  if ('node' in source && source.node !== null && use !== 'base') {
    chargeCreated(bill, source.node, grade);
  }
};

/** A value that was kept somewhere, and that may be called or handed on from there. */
function chargeKept(bill: Bill, { node, parts, from }: Kept, use: Use): void {
  if (from.length === 0 && parts.length === 0) chargeValue(bill, node, 'name', use);
  for (const one of parts) chargeValue(bill, one, 'name', 'value');
  for (const one of from)
    if (isFirst(bill, one, 'name', 'value')) chargeGivenTo(bill, one, 'value');
}

/** Notes that something is read which other code changes. */
export function noteFillers(bill: Bill, key: object): void {
  chargeCode(bill, key);
  const filler = bill.charging.fillers.get(key);
  if (filler === undefined || !isFirst(bill, filler, 'name', 'value')) return;
  for (const unit of filler.units) (unit.kind === 'load' ? bill.setters : bill.fillers).add(unit);
  for (const one of filler.kept) chargeKept(bill, one, 'value');
}

/** Whoever has a list of functions can call them. */
export function chargeCode(bill: Bill, key: object): void {
  const code = bill.charging.stored.get(key);
  if (code === undefined || !isFirst(bill, code, 'name', 'value')) return;
  for (const one of code) chargeValue(bill, one, 'name', 'value');
}

/** Values that only the code around them charges, unless they are taken apart. */
const MADE = /^(?:Array|Await|Binary|Call|New|Template)/;

/** The same, with everything that is written as data. */
const BARE = /^(?:Array|Await|Binary|Call|Literal|New|Object|Template|Unary)/;

function chargeGivenTo(bill: Bill, source: ParamSource, use: Use): void {
  const { info, index, path } = source;
  for (const one of bill.charging.given.get(info) ?? []) {
    const isWhole = one.place === index && path.length === 0;
    if (isGivenAt(source, one.place)) chargeKept(bill, one, isWhole ? use : 'value');
  }
}

function chargeParameter(bill: Bill, source: ParamSource, grade: Grade, use: Use): void {
  const { info, path } = source;
  chargeGivenTo(bill, source, use);
  if (info.frame === null) return;
  for (const bound of boundTo(source).map(spreadOf)) {
    chargePath(bill, bound, path, grade, use);
    if (BARE.test(bound.type)) bill.setters.add(info.frame.load);
    if (use !== 'base' && MADE.test(bound.type)) chargeKept(bill, toKept(bound), 'value');
  }
}

const CHARGE_SOURCE: Readonly<Partial<Record<Source['from'], ChargeSource>>> = {
  class: chargeLiteral,
  function: chargeLiteral,
  import: (bill, source, grade, use) => {
    if (source.from !== 'import') return;
    if (source.name === '*') chargeModule(bill, source.site, grade, use);
    else {
      const { definitions } = siteMember(bill.charging.world, source.site, source.name);
      for (const one of definitions) chargeDefinition(bill, one, grade, use);
    }
  },
  param: (bill, source, grade, use) => {
    if (source.from === 'param') chargeParameter(bill, source, grade, use);
  },
  data: (bill, source) => {
    if (source.from === 'data' && source.node !== null)
      chargeKept(bill, toKept(source.node), 'value');
  },
  element: (bill, source, _, use) => {
    if (source.from === 'element') chargeKept(bill, toKept(source.node), use);
  },
  value: (bill, source, grade, use) => {
    if (source.from === 'value') chargePath(bill, source.node, source.path, grade, use);
  },
};

/** `const { a: { b } } = node` reads `node.a.b`. */
function chargePath(
  bill: Bill,
  node: AstNode,
  path: readonly string[],
  grade: Grade,
  use: Use,
): void {
  chargeValue(bill, node, grade, path.length === 0 ? use : 'base');
  let values = path.length === 0 ? [] : valuesOf(bill.charging.world, node);
  path.forEach((name, index) => {
    values = chargeStep(bill, values, name, grade, index === path.length - 1 ? use : 'base');
  });
}
