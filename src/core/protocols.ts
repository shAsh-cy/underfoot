import { type AstNode, nodeAt, nodesAt, staticKey } from './ast.ts';
import type { Bill } from './bill.ts';
import { COMMON_MEMBERS, PLAIN_RESULTS } from './builtins.ts';
import { spreadOf } from './given.ts';
import { targetOf } from './handover.ts';
import { type Holder, isHolder, UNKNOWN, type Value } from './holders.ts';
import { literalOf } from './keys.ts';
import { chargeByName, chargeHeld, chargeLookup, chargeSource } from './lookup.ts';
import { infoOf } from './marks.ts';
import { basesOf, membersOf } from './members.ts';
import { chargeCopiedGetters } from './setters.ts';
import { isPlainData, unwrap } from './shapes.ts';
import { valuesOf } from './values.ts';
import type { World } from './world.ts';

type Ask = (bill: Bill, node: AstNode) => void;

/** Members that the language asks for when it makes a text or a number of a value. */
const TEXT = ['toString', 'valueOf', '@@toPrimitive', '@@toStringTag'];

function chargeProtocol(bill: Bill, value: Holder, name: string): void {
  if (membersOf(bill.charging.world, value, name).definitions.length > 0) {
    chargeLookup(bill, [value], name, 'exact', 'call');
  } else if (name === 'toString') chargeSource(bill, [value], 'exact');
}

function askFor(bill: Bill, values: readonly Value[], names: readonly string[]): void {
  const known = new Set(values.filter(isHolder));
  const heirs = [...new Set(values.filter(({ kind }) => kind === 'heirs'))];
  const isUnsure = values.some(({ kind }) => kind === 'unknown');
  for (const name of names) {
    for (const value of known) chargeProtocol(bill, value, name);
    if (heirs.length > 0) chargeLookup(bill, heirs, name, 'name', 'call');
    if (isUnsure) chargeByName(bill, name, 'call');
  }
}

/** Members that built-in code asks for: `for..of`, `${a}`, `await a`. */
export const protocol =
  (...names: readonly string[]): Ask =>
  (bill, node) =>
    askFor(bill, valuesOf(bill.charging.world, node), names);

const MOST_PARTS = 1000;

/**
 * A value and everything inside of it that is written down. A list or an object that stands in a
 * variable can have got more since.
 */
function contentsOf(world: World, root: AstNode): readonly Value[] {
  const found: Value[] = [];
  const pending = [root];
  for (const one of pending) {
    if (pending.length > MOST_PARTS) return [...found, UNKNOWN];
    const node = unwrap(spreadOf(one));
    if (isPlainData(node)) continue;
    if (node.type === 'ArrayExpression') pending.push(...nodesAt(node, 'elements'));
    else if (node.type !== 'ObjectExpression') found.push(...filled(world, node));
    else {
      for (const property of nodesAt(node, 'properties')) {
        pending.push(nodeAt(property, 'value') ?? property);
      }
    }
    if (node.type === 'ObjectExpression') found.push(...valuesOf(world, node));
  }
  return found;
}

function filled(world: World, node: AstNode): readonly Value[] {
  const values = valuesOf(world, node);
  const isList = literalOf(node)?.type === 'ArrayExpression';
  return isList || values.some(isHolder) ? [...values, UNKNOWN] : values;
}

/** A list becomes a text element by element. */
export const chargeText: Ask = (bill, node) => {
  const isList = literalOf(node)?.type === 'ArrayExpression';
  (isList ? within : protocol)(...TEXT)(bill, node);
};

/** The same for built-in code that also looks at what is inside: `JSON.stringify({ a })`. */
export const within =
  (...names: readonly string[]): Ask =>
  (bill, node) =>
    askFor(bill, contentsOf(bill.charging.world, node), names);

const toText = within(...TEXT);
export const chargeJoined: Ask = toText;
const iterate = protocol('@@iterator', '@@asyncIterator');
const settle = within('then');
const inspect = within(...TEXT, '@for:nodejs.util.inspect.custom');

/** Everything that code which is not looked at can ask of any value without knowing it. */
const askAll = within(
  ...TEXT,
  'toJSON',
  'then',
  'length',
  '@@iterator',
  '@@asyncIterator',
  '@for:nodejs.util.inspect.custom',
);

const walkAndSettle: Ask = (bill, node) => {
  iterate(bill, node);
  settle(bill, node);
};

const askJson = within('toJSON', ...TEXT);

const serialize: Ask = (bill, node) => {
  askJson(bill, node);
  chargeCopiedGetters(bill, node);
};

type Which = 'first' | 'rest' | 'every';

/** The arguments of a built-in function that it calls methods of, and which methods. */
interface Conversion {
  readonly path: RegExp;
  readonly which: Which;
  readonly ask: Ask;
}

const on = (path: RegExp, which: Which, ask: Ask): Conversion => ({ path, which, ask });

const TEXT_FUNCTIONS =
  /^(?:parseInt|parseFloat|isNaN|isFinite|(?:en|de)codeURI(?:Component)?|(?:un)?escape)$/;

/** Built-in functions that call methods of what they get. The first that fits counts. */
const CONVERSIONS: readonly Conversion[] = [
  on(/^JSON\.stringify$/, 'first', serialize),
  on(/^Object\.(?:entries|values)$/, 'first', chargeCopiedGetters),
  on(/^Promise\.(?:all|allSettled|any|race)$/, 'first', walkAndSettle),
  on(/^Promise\.(?:resolve|try)$/, 'first', settle),
  on(/^(?:Array\.from\w*|Object\.(?:fromEntries|groupBy)|Map\.groupBy)$/, 'first', iterate),
  on(/^(?:Weak)?(?:Map|Set)$/, 'first', iterate),
  on(/^\w*Array(?:\.from)?$/, 'first', iterate),
  on(/^(?:console\.\w+|util\.(?:format|formatWithOptions|inspect))$/, 'every', inspect),
  on(/^Object\.prototype\.toString\.(?:apply|call)$/, 'every', within('@@toStringTag')),
  on(/^Array(?:\.prototype)?\.\w+\.(?:apply|call)$/, 'every', within(...TEXT, 'length')),
  on(/\.(?:apply|bind|call)$/, 'rest', within(...TEXT, 'then')),
  on(/^(?:\w*Error|DOMException)$/, 'every', toText),
  on(
    /^(?:String|Number|BigInt|Symbol|RegExp|Date|URL|URLSearchParams)(?:\.\w+)?$/,
    'every',
    toText,
  ),
  on(/^(?:Math|Intl|Buffer|path|querystring|url)\.\w+$/, 'every', toText),
  on(/^(?:Object|Reflect)\.(?:has\w*|get\w*|set|define\w+|apply|construct)$/, 'rest', toText),
  on(TEXT_FUNCTIONS, 'every', toText),
];

/** Methods of texts that make a text of what they get, or ask it how to search. */
const ON_TEXTS = new Set(
  `concat endsWith includes indexOf lastIndexOf localeCompare match matchAll padEnd padStart repeat
  hasOwnProperty propertyIsEnumerable
  replace replaceAll search split startsWith test exec`.split(/\s+/),
);

const search = within(
  ...TEXT,
  '@@isConcatSpreadable',
  'length',
  '@@match',
  '@@matchAll',
  '@@replace',
  '@@search',
  '@@split',
);

const PROMISING = new Set(['then', 'catch', 'finally']);

/** What the callbacks of `a.then(b)` give back is waited for, and `a` goes to them. */
function chargePromise(bill: Bill, object: AstNode, args: readonly AstNode[]): void {
  const { world } = bill.charging;
  for (const value of valuesOf(world, object)) {
    if (value.kind === 'instance') continue;
    chargeHeld(bill, value, 'name');
  }
  const infos = args.flatMap((one) => infoOf(unwrap(one)) ?? []);
  for (const one of infos.flatMap(({ returns }) => returns)) settle(bill, one);
}

function chargeMethod(bill: Bill, callee: AstNode, args: readonly AstNode[]): void {
  const name = staticKey(callee, 'property') ?? '';
  const object = nodeAt(callee, 'object');
  if (object === null) return;
  if (PROMISING.has(name)) chargePromise(bill, object, args);
  if (ON_TEXTS.has(name)) for (const one of args) search(bill, one);
}

const MOST_BASES = 20;

/** The built-in functions that a call runs, also as the constructor of a class without its own. */
function builtInPaths(world: World, callee: AstNode): readonly string[] {
  const pending = [...valuesOf(world, callee)];
  for (const one of pending) {
    if (pending.length > MOST_BASES) break;
    if (one.kind === 'class' && one.classInfo?.construct === null) {
      pending.push(...basesOf(world, one));
    }
  }
  return pending.flatMap((one) => (one.kind === 'builtin' ? one.path : []));
}

/** A method of a built-in value that is not one of the well-known ones: `format.format(a)`. */
const isRare = (callee: AstNode): boolean => {
  const name = staticKey(callee, 'property');
  return name === null || !(COMMON_MEMBERS.has(name) || PLAIN_RESULTS.has(name));
};

const SLICES: Readonly<Record<Which, readonly [number, number?]>> = {
  first: [0, 1],
  rest: [1],
  every: [0],
};

/** What a built-in function of this path does with its arguments. */
function chargeBuiltIn(bill: Bill, path: string, args: readonly AstNode[]): void {
  const found = CONVERSIONS.find((one) => one.path.test(path));
  if (found === undefined) return;
  for (const one of args.slice(...SLICES[found.which])) found.ask(bill, one);
}

/** Charges the methods that built-in code calls on its arguments and on what is inside of them. */
export function chargeConversions(bill: Bill, call: AstNode): void {
  const written = nodeAt(call, 'callee');
  if (written === null) return;
  const callee = unwrap(written);
  const args = nodesAt(call, 'arguments');
  const { world } = bill.charging;
  const paths = builtInPaths(world, callee);
  for (const path of paths) chargeBuiltIn(bill, path, args);
  if (callee.type === 'MemberExpression') chargeMethod(bill, callee, args);
  const isElsewhere = targetOf(world, call) !== 'package' || (paths.includes('') && isRare(callee));
  if (isElsewhere) for (const one of args) askAll(bill, one);
}
