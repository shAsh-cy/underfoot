import { type AstNode, isIdentifier, namePath, nodeAt, pushChildren, walkTree } from './ast.ts';
import { liveOf, markLive } from './marks.ts';

/** What is known about the module that a file is loaded as. */
export interface Host {
  readonly esm: boolean;
  /** The file gives itself a global `define`. */
  readonly hasDefine: boolean;
  /** False when a declaration stands below code that asks for its name. */
  readonly isPlain: boolean;
}

export const hostOf = (text: string, esm: boolean): Host => ({
  esm,
  hasDefine: /\bdefine\s*=[^=]/.test(text),
  isPlain: true,
});

/** Where a choice stands. */
export interface ChoicePlace {
  readonly host: Host;
  /** Outside of every function that has a `this` of its own. */
  readonly isTop: boolean;
  /** `module` for a name that stands for what the host gives, and null for any other name. */
  readonly hostName: (name: string) => string | null;
}

interface Question extends ChoicePlace {
  /** Packages are read as in development, where nothing is minified yet. */
  readonly isDevelopment: boolean;
}

/** What `typeof` gives in a module that `require` loads. */
const COMMONJS = new Set(['exports', 'module', 'module.exports']);

const pathOf = (node: AstNode | null): string =>
  node === null ? '' : (namePath(node)?.join('.') ?? '');

/** A path that starts with something the host gives, by the name that the host has for it. */
function hostPath({ hostName }: Question, node: AstNode | null): string {
  const [root, ...rest] = (node === null ? null : namePath(node)) ?? [];
  const name = root === undefined || rest.length > 1 ? null : hostName(root);
  return name === null ? '' : [name, ...rest].join('.');
}

const isExports = (question: Question, node: AstNode | null): boolean =>
  COMMONJS.has(hostPath(question, node));

function typeName(question: Question, node: AstNode): string | null {
  if (node.type !== 'UnaryExpression' || node.operator !== 'typeof') return null;
  const argument = nodeAt(node, 'argument');
  if (isExports(question, argument)) return 'object';
  const isMissing = !question.host.hasDefine && hostPath(question, argument) === 'define';
  return isMissing ? 'undefined' : null;
}

/** The fixed text that one side of a comparison gives, or null. */
function sideOf(question: Question, node: AstNode, other: unknown): unknown {
  if (node.type === 'Literal') return typeof node.value === typeof other ? node.value : null;
  if (!pathOf(node).endsWith('process.env.NODE_ENV')) return typeName(question, node);
  return question.isDevelopment && other === 'production' ? 'development' : null;
}

const EQUAL = new Set(['===', '==']);
const UNEQUAL = new Set(['!==', '!=']);

function comparison(question: Question, test: AstNode): boolean | null {
  const operator = String(test.operator);
  if (!EQUAL.has(operator) && !UNEQUAL.has(operator)) return null;
  const [left, right] = [nodeAt(test, 'left'), nodeAt(test, 'right')];
  const [side, literal] = left?.type === 'Literal' ? [right, left] : [left, right];
  if (side === null || literal?.type !== 'Literal') return null;
  const known = sideOf(question, side, literal.value);
  return known === null ? null : (known === literal.value) === EQUAL.has(operator);
}

function negated(question: Question, test: AstNode): boolean | null {
  const outcome = test.operator === '!' ? outcomeOf(question, nodeAt(test, 'argument')) : null;
  return outcome === null ? null : !outcome;
}

function both(question: Question, test: AstNode): boolean | null {
  if (test.operator !== '&&') return null;
  const left = outcomeOf(question, nodeAt(test, 'left'));
  if (left === false) return false;
  const right = outcomeOf(question, nodeAt(test, 'right'));
  return right === false || left === true ? right : null;
}

type Answer = (question: Question, test: AstNode) => boolean | null;

const isPlainValue = (value: unknown): boolean =>
  typeof value === 'boolean' || typeof value === 'number' || typeof value === 'string';

const ANSWERS: Readonly<Record<string, Answer>> = {
  BinaryExpression: comparison,
  Identifier: (question, test) => isExports(question, test) || null,
  Literal: (_, { value }) => (isPlainValue(value) ? Boolean(value) : null),
  LogicalExpression: both,
  MemberExpression: (question, test) => isExports(question, test) || null,
  // `this` is `exports` in CommonJS and nothing in an ES module. Compilers write
  // `this && this.__helper` into both.
  ThisExpression: ({ host, isTop }) => (isTop ? !host.esm : null),
  UnaryExpression: negated,
};

/** The outcome of a test for the module system or the mode. Null for any other test. */
const outcomeOf = (question: Question, test: AstNode | null): boolean | null =>
  test === null ? null : (ANSWERS[test.type]?.(question, test) ?? null);

const testOf = (node: AstNode): AstNode | null =>
  nodeAt(node, node.type === 'LogicalExpression' ? 'left' : 'test');

/** The parts of a choice that run when its test has this outcome. */
function partsFor(node: AstNode, outcome: boolean): readonly AstNode[] {
  const isLogical = node.type === 'LogicalExpression';
  if (isLogical && outcome !== (node.operator === '&&')) return [];
  const taken = nodeAt(node, isLogical ? 'right' : outcome ? 'consequent' : 'alternate');
  return taken === null ? [] : [taken];
}

function loadsFile(part: AstNode): boolean {
  let isFound = false;
  walkTree(part, null, (node, _, push) => {
    isFound ||= node.type === 'CallExpression' && isIdentifier(nodeAt(node, 'callee'), 'require');
    if (!isFound) pushChildren(node, null, push);
  });
  return isFound;
}

/** The outcome in development, for a choice that leaves out a whole file in production. */
function modeOutcome(place: ChoicePlace, node: AstNode): boolean | null {
  const outcome = outcomeOf({ ...place, isDevelopment: true }, testOf(node));
  return outcome !== null && partsFor(node, !outcome).some(loadsFile) ? outcome : null;
}

/** Finds out which part of a choice runs, and keeps that with the node. */
export function settleChoice(place: ChoicePlace, node: AstNode): readonly AstNode[] | null {
  if (node.operator === '??') return null;
  const outcome =
    outcomeOf({ ...place, isDevelopment: false }, testOf(node)) ?? modeOutcome(place, node);
  const live = outcome === null ? null : partsFor(node, outcome);
  markLive(node, live);
  return live;
}

/** The parts of a choice that run, or null when that is only known at run time. */
export const liveBranch = (node: AstNode): readonly AstNode[] | null => liveOf(node);
