import { type AstNode, isNode } from './ast.ts';
import { contextOf } from './consumer-context.ts';
import { along } from './consumer-evaluate.ts';
import type { FileFacts } from './consumer-facts.ts';
import { evalIn } from './consumer-loaders.ts';
import { isSkipped, type Run } from './consumer-members.ts';
import { nodesIn, staticKey } from './consumer-pattern.ts';
import { awaited, type Entry, entryKey, type Value } from './consumer-values.ts';
import type { Visit } from './consumer-walk.ts';
import type { Use } from './model.ts';
import { isGivenByCall, opened, withGiven } from './ways.ts';

/** Places where a value of the package ends without any code that could use a member of it. */
const ENDS = new Set([
  'ExpressionStatement.expression',
  'IfStatement.test',
  'WhileStatement.test',
  'DoWhileStatement.test',
  'ForStatement.test',
  'ForStatement.init',
  'ForStatement.update',
  'ConditionalExpression.test',
  'SwitchStatement.discriminant',
  'SwitchCase.test',
  'CallExpression.callee',
  'NewExpression.callee',
  'TaggedTemplateExpression.tag',
]);

/** Expressions that only hand their inner value on. `await` is none, because it calls `then`. */
const HANDS_ON = new Set([
  'ChainExpression.expression',
  'TSNonNullExpression.expression',
  'TSAsExpression.expression',
  'TSTypeAssertion.expression',
  'TSSatisfiesExpression.expression',
  'TSInstantiationExpression.expression',
  'ConditionalExpression.consequent',
  'ConditionalExpression.alternate',
  'LogicalExpression.left',
  'LogicalExpression.right',
]);

const SAME = /^[!=]==$/;
const LOOSE = /^[!=]=$/;
const LOOKS = /^(?:typeof|void|!)$/;
const STORES = /^(?:=|\|\|=|&&=|\?\?=)$/;

/** A name, or properties with written names that end in names. Other patterns run an iterator. */
function isFollowed(pattern: unknown): boolean {
  if (!isNode(pattern)) return false;
  if (pattern.type === 'Identifier') return true;
  if (pattern.type === 'AssignmentPattern') return isFollowed(pattern.left);
  if (pattern.type !== 'ObjectPattern') return false;
  return nodesIn(pattern.properties).every(
    (one) => one !== null && staticKey(one, 'key') !== null && isFollowed(one.value),
  );
}

/** `this.#client` can only be read in the class around it, where the scan sees every use. */
const isPrivate = (node: AstNode, key: 'property' | 'key'): boolean =>
  staticKey(node, key)?.startsWith('#') === true;

const isOwnPrivate = (node: unknown): boolean =>
  isNode(node) &&
  node.type === 'MemberExpression' &&
  isNode(node.object) &&
  node.object.type === 'ThisExpression' &&
  isPrivate(node, 'property');

const isNothing = (node: unknown): boolean =>
  isNode(node) && ((node.type === 'Literal' && node.value === null) || node.name === 'undefined');

/** What becomes of a value in the end. `call` is a call that hands it to the package. */
type End = 'seen' | 'lost' | { readonly call: AstNode };

/** The same, or what the expression around it does with it. */
type Fate = End | Visit;

const when = (isSeen: boolean): Fate => (isSeen ? 'seen' : 'lost');

function declared({ node, parent }: Visit): Fate {
  const list = parent?.node;
  const isPlain = list?.kind === 'const' || list?.kind === 'let' || list?.kind === 'var';
  const isExported = parent?.parent?.node.type === 'ExportNamedDeclaration';
  return when(isPlain && !isExported && isFollowed(node.id));
}

function compared({ key }: Visit, { node }: Visit): Fate {
  const operator = String(node.operator);
  if (LOOSE.test(operator)) return when(isNothing(key === 'left' ? node.right : node.left));
  return when(SAME.test(operator) || (operator === 'instanceof' && key === 'left'));
}

const isLast = (list: unknown, node: AstNode): boolean =>
  Array.isArray(list) && list.at(-1) === node;

/** Uses of a value that the scan sees completely. Every use that is not listed loses it. */
const FATES: ReadonlyMap<string, (visit: Visit, parent: Visit) => Fate> = new Map([
  ['MemberExpression.object', (_, { node }) => when(staticKey(node, 'property') !== null)],
  ['VariableDeclarator.init', (_, parent) => declared(parent)],
  [
    'AssignmentExpression.right',
    (_, parent) => {
      const { left, operator } = parent.node;
      const isKept = isFollowed(left) || isOwnPrivate(left);
      return isKept && STORES.test(String(operator)) ? parent : 'lost';
    },
  ],
  [
    'AssignmentPattern.right',
    (_, { node, parent }) =>
      when(isFollowed(node.left) && parent?.node.type !== 'TSParameterProperty'),
  ],
  ['PropertyDefinition.value', (_, { node }) => when(isPrivate(node, 'key'))],
  ['UnaryExpression.argument', (_, { node }) => when(LOOKS.test(String(node.operator)))],
  ['BinaryExpression.left', compared],
  ['BinaryExpression.right', compared],
  [
    'SequenceExpression.expressions',
    (visit, parent) => (isLast(parent.node.expressions, visit.node) ? parent : 'seen'),
  ],
]);

const CALLS = /^(?:Call|New)Expression\.arguments$/;

/** True for a call that runs code of the package. */
function isCallBack(run: Run, { node, scope }: Visit): boolean {
  const values = isNode(node.callee) ? run.evaluate(node.callee, scope) : [];
  return values.length > 0 && values.every(({ kind }) => kind === 'entry' || kind === 'outcome');
}

function fateOf(run: Run, visit: Visit, parent: Visit): Fate {
  const place = `${parent.node.type}.${visit.key}`;
  if (ENDS.has(place)) return 'seen';
  if (HANDS_ON.has(place)) return parent;
  if (CALLS.test(place)) return isCallBack(run, parent) ? { call: parent.node } : 'lost';
  return FATES.get(place)?.(visit, parent) ?? 'lost';
}

function endOf(run: Run, visit: Visit): End {
  let current = visit;
  while (current.parent !== null) {
    const fate = fateOf(run, current, current.parent);
    if (typeof fate === 'string' || 'call' in fate) return fate;
    current = fate;
  }
  return 'lost';
}

/** The places at which a call can be reported: its start, and the last name in it. */
const placesOf = (file: string, { callee }: AstNode): readonly string[] =>
  [callee, isNode(callee) ? callee.property : null]
    .filter(isNode)
    .map(({ loc }) => placeKey(file, loc.start.line, loc.start.column));

const placeKey = (file: string, line: number, column: number): string =>
  JSON.stringify([file, line, column]);

/** Where a value was made. What a call gives counts for the call, which is a use of its own. */
function originOf(value: Value): Entry | null {
  const inner = awaited(value);
  return inner.kind !== 'outcome' || isGivenByCall(inner.ways) ? null : inner.origin;
}

/** Places in the package whose results are used in ways that the scan does not see. */
export class Escapes {
  readonly #origins = new Set<string>();
  /** What a call of the package gets that the package made before, by the place of the call. */
  readonly #given = new Map<string, Entry[]>();
  /** Set when a limit cut the scan short, so that no use counts as the only one. */
  #isCut = false;

  /** `mix.call(own)` runs a function of the package on an object of the user, which keeps it all. */
  lend(value: Value): void {
    if (value.kind === 'entry') this.#origins.add(entryKey(value));
  }

  add(value: Value): void {
    const origin = originOf(value);
    if (origin !== null) this.#origins.add(entryKey(origin));
  }

  give(value: Value, places: readonly string[]): void {
    const origin = originOf(value);
    if (origin === null) return;
    for (const place of places) {
      const known = this.#given.get(place) ?? [];
      if (!known.some((one) => entryKey(one) === entryKey(origin))) {
        this.#given.set(place, [...known, origin]);
      }
    }
  }

  cut(): void {
    this.#isCut = true;
  }

  /** The use with a mark when its value is lost, and with what the package gets there. */
  mark(use: Use): Use {
    if (use.use === 'import') return use;
    const { specifier, mode, members } = use;
    const isOpen =
      this.#isCut || this.#origins.has(entryKey({ kind: 'entry', specifier, mode, members }));
    // Another entry of the package is another file, which this use does not lead to.
    const given = (this.#given.get(placeKey(use.file, use.line, use.column)) ?? [])
      .filter((one) => one.specifier === specifier && one.mode === mode)
      .map((one) => one.members);
    return withGiven(isOpen ? opened(use) : use, given);
  }
}

/** A member of plain data is no use of its own, so its getter counts where the data was made. */
function isUncounted(visit: Visit): boolean {
  const context = contextOf(visit);
  return context !== 'call' && context !== 'nothing';
}

const LENDING: ReadonlySet<string | null> = new Set(['call', 'apply', 'bind']);

const isData = (value: Value): boolean => value.kind === 'outcome' && value.data;

/** Notes the values behind a member that is read and gives no use. */
function noteObject(run: Run, visit: Visit, escapes: Escapes): void {
  const { node, scope } = visit;
  if (node.type !== 'MemberExpression' || !isNode(node.object)) return;
  const name = staticKey(node, 'property');
  const isUnnamed = isSkipped(name);
  for (const one of run.evaluate(node.object, scope)) {
    if (LENDING.has(name)) escapes.lend(one);
    if (isUnnamed || (isData(one) && isUncounted(visit))) escapes.add(one);
  }
}

/** Notes where the value of one expression ends. */
function noteEnd(run: Run, facts: FileFacts, visit: Visit, escapes: Escapes): void {
  const end = visit.mode === 'value' ? endOf(run, visit) : 'seen';
  if (end === 'seen') return;
  const values = run.evaluate(visit.node, visit.scope);
  const places = end === 'lost' ? [] : placesOf(facts.path, end.call);
  for (const one of values) {
    if (end === 'lost') escapes.add(one);
    else escapes.give(one, places);
  }
}

/** Notes every value of the package that one file loses. */
export function noteEscapes(run: Run, facts: FileFacts, escapes: Escapes): void {
  for (const visit of [...facts.visits, ...facts.calls]) {
    noteObject(run, visit, escapes);
    noteEnd(run, facts, visit, escapes);
  }
  if (evalIn(facts) !== null) {
    for (const cell of facts.cells) {
      for (const one of run.world.valuesOf(cell)) escapes.add(one);
    }
  }
  for (const { pick, base, path } of facts.picks) {
    for (const one of along(run, base, path)) {
      if (isData(one) || isSkipped(pick.name)) escapes.add(one);
    }
  }
}
