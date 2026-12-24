import { type AstNode, nodeAt, nodesAt, staticKey } from './ast.ts';
import { addAll, type Bill, type Charging, charge, openBill } from './bill.ts';
import { COMMON_MEMBERS, LANGUAGE_OBJECTS } from './builtins.ts';
import { isGivenAt, receiving } from './called.ts';
import { chargeDefinition } from './charge.ts';
import type { GivenArguments } from './given.ts';
import { DATA, type Heirs, type Holder, isHolder, type Value } from './holders.ts';
import { literalOf } from './keys.ts';
import { chargeTables } from './lookup.ts';
import { unitOfCode, variableOf } from './marks.ts';
import { allMembers, bodyOf, isMaker, siteMember, unitOfMaker } from './members.ts';
import type { ParamSource, Write } from './program.ts';
import { rootOf, unwrap } from './shapes.ts';
import { valuesOf } from './values.ts';
import { instancesOf, type World } from './world.ts';

/** Every method can be meant, but nothing says that one of them is. */
export function chargeMethods(bill: Bill, holder: Holder): void {
  chargeTables(bill, holder, 'name');
  charge(bill, unitOfMaker(holder), 'name');
  bill.charging.whole.add(holder);
  for (const one of allMembers(bill.charging.world, holder)) {
    if (one.accessor === 'set') charge(bill, unitOfCode(one.value), 'name');
    else chargeDefinition(bill, one, 'name', 'value');
  }
}

/** What a class or a function gives when it is constructed or called. */
export function outcomesOf(world: World, value: Value): readonly Value[] {
  if (!isMaker(value)) return [];
  const returns = bodyOf(value)?.returns ?? [];
  return [instancesOf(world, value), ...returns.flatMap((one) => valuesIn(world, one))];
}

/** Classes that a function was given to make this one from: `(Base) => class extends Base {}`. */
function parentsGiven(
  { world, given }: Charging,
  { classInfo, members }: Holder,
): readonly Value[] {
  const base = classInfo === null ? null : nodeAt(classInfo.node, 'superClass');
  const prototypes = (members.get('prototype') ?? []).map(({ value }) => value);
  return [...prototypes, ...(base === null ? [] : [base])]
    .flatMap((node) => variableOf(rootOf(unwrap(node)))?.sources ?? [])
    .flatMap((source) => (source.from === 'param' ? givenTo(given, source) : []))
    .flatMap((node) => valuesOf(world, node));
}

const givenTo = (given: GivenArguments, source: ParamSource): readonly AstNode[] =>
  (given.get(source.info) ?? []).flatMap(({ node, place }) =>
    isGivenAt(source, place) ? [node] : [],
  );

/** `other(this)` in a base class. Worked out once for all code that hands `this` on. */
function openedHeirs({ charging }: Bill, { takers }: Heirs): Bill {
  const known = charging.found.get(takers);
  if (known !== undefined) return known;
  const bill = openBill(charging);
  charging.found.set(takers, bill);
  chargeOpen(bill, takers);
  return bill;
}

/**
 * Charges the methods of values that code outside of the packages gets, and those of everything
 * that these methods give back in turn.
 */
export function chargeOpen(bill: Bill, start: readonly Value[]): void {
  const { world } = bill.charging;
  const seen = new Set<Value>();
  const pending = [...start];
  for (let value = pending.pop(); value !== undefined; value = pending.pop()) {
    if (seen.has(value)) continue;
    seen.add(value);
    if (value.kind === 'heirs') addAll(bill, openedHeirs(bill, value));
    if (!isHolder(value)) continue;
    // The functions in an object are charged with the object.
    if (value.kind !== 'object') chargeMethods(bill, value);
    for (const one of allMembers(world, value)) pending.push(...valuesIn(world, one.value));
    pending.push(...outcomesOf(world, value));
    if (bill.isUser) pending.push(...parentsGiven(bill.charging, value.maker ?? value));
  }
}

const MOST_PARTS = 1000;

/** True for `new Map(a)` and `new Error(a, b)`, which keep what they get. */
function isKeeping(world: World, node: AstNode): boolean {
  const callee = node.type === 'NewExpression' ? nodeAt(node, 'callee') : null;
  return callee !== null && valuesOf(world, callee).some(({ kind }) => kind === 'builtin');
}

/** What an expression gives. A list stands for what is in it, and so does `new Map(list)`. */
function valuesIn(world: World, root: AstNode): readonly Value[] {
  const found: Value[] = [];
  const pending = [root];
  for (const node of pending) {
    if (pending.length > MOST_PARTS) break;
    const list = literalOf(node);
    if (list?.type === 'ArrayExpression') pending.push(...nodesAt(list, 'elements'));
    else if (list !== null && isKeeping(world, list)) pending.push(...nodesAt(list, 'arguments'));
    else found.push(...valuesOf(world, node));
  }
  return found;
}

type Target = 'package' | 'outside' | 'unknown';

/** Whose code runs when a value is called. */
function ownerOf(value: Value): Target {
  if (value.kind === 'unknown') return 'unknown';
  if (value.kind === 'external') return 'outside';
  const root = value.kind === 'builtin' ? value.path.split('.')[0] : undefined;
  if (root === undefined || root === '') return 'package';
  if (root === 'arguments') return 'unknown';
  // Functions of the language call nothing by name, apart from what is looked at elsewhere.
  return LANGUAGE_OBJECTS.has(root) ? 'package' : 'outside';
}

const MOST_NAMES = 5;

/**
 * True for a function that the package made while it was loaded, before any code of a user ran.
 * What it does with a member has a name.
 */
function isMade(world: World, callee: AstNode, depth = 0): boolean {
  const variable = variableOf(rootOf(unwrap(callee)));
  const around = variable?.scope.info ?? null;
  const isLoaded = around === null || around.frame !== null;
  if (variable === null || !isLoaded || depth > MOST_NAMES) return false;
  return variable.sources.every((one) => {
    if (one.from === 'value') return one.node.type === 'CallExpression';
    if (one.from !== 'import' || one.name === '*') return false;
    const { definitions } = siteMember(world, one.site, one.name);
    return definitions.some(({ value }) => isMade(world, value, depth + 1));
  });
}

/** `callback.call(this)`: true when nothing shows which function runs. */
function runsUnknown(world: World, call: AstNode): boolean {
  const node = unwrap(nodeAt(call, 'callee') ?? call);
  const ran = LENDING.test(staticKey(node, 'property') ?? '') ? nodeAt(node, 'object') : null;
  if (ran === null || isMade(world, ran)) return false;
  const owners = valuesOf(world, ran).map(ownerOf);
  return owners.length > 0 && owners.every((one) => one === 'unknown');
}

const LENDING = /^(?:call|apply)$/;

/** Whose code a call runs, as far as that is known. */
export function targetOf(world: World, call: AstNode): Target {
  const callee = nodeAt(call, 'callee');
  if (callee === null || receiving(world, call) !== null) return 'package';
  if (COMMON_MEMBERS.has(staticKey(unwrap(callee), 'property') ?? '')) return 'package';
  const values = valuesOf(world, callee);
  const owners = values.map(ownerOf);
  if (owners.includes('outside')) return 'outside';
  // `isArray = Array.isArray || other` is what it looks like.
  const isLanguage = values.some(
    (one) => one !== DATA && one.kind === 'builtin' && ownerOf(one) === 'package',
  );
  return owners.includes('unknown') && !isLanguage && !isMade(world, callee)
    ? 'unknown'
    : 'package';
}

/** `other(new Plugin())`: whoever gets an object can call its methods. */
export function chargeHandedOver(bill: Bill, call: AstNode): void {
  const { world } = bill.charging;
  const isKnown = targetOf(world, call) === 'package';
  if (isKnown && !runsUnknown(world, call)) return;
  const given = nodesAt(call, 'arguments').flatMap((one) => valuesIn(world, one));
  // Libraries also call functions on what they export, and the user has all of that anyway.
  chargeOpen(bill, isKnown ? given.filter(({ kind }) => OWN.has(kind)) : given);
}

const OWN: ReadonlySet<Value['kind']> = new Set(['instance', 'object']);

/** `<View />`, `yield new Row()` and `throw new Failure()` give an object to code elsewhere. */
export function chargeGiven(bill: Bill, node: AstNode): void {
  chargeOpen(bill, valuesIn(bill.charging.world, node));
}

/** `String.prototype` and `Math`: a member that is put there is there for everyone. */
const isLanguageObject = (value: Value): boolean =>
  value.kind === 'builtin' && LANGUAGE_OBJECTS.has(value.path.split('.')[0] ?? '');

/** True for an object that code outside of the packages has too. */
function isShared(world: World, target: AstNode): boolean {
  const values = valuesOf(world, target);
  const owners = values.map(ownerOf);
  if (owners.includes('outside') || values.some(isLanguageObject)) return true;
  const sources = variableOf(rootOf(unwrap(target)))?.sources ?? [];
  return !owners.includes('package') && sources.some(({ from }) => from === 'param');
}

/** `const old = root._` and later `root._ = old` gives nothing away that was not there before. */
function isPutBack(world: World, stored: AstNode): boolean {
  const [source, ...others] = variableOf(unwrap(stored))?.sources ?? [];
  if (source?.from !== 'value' || others.length > 0) return false;
  const object = nodeAt(unwrap(source.node), 'object');
  return object !== null && isShared(world, object);
}

/**
 * `window.View = View` and `request.view = view`: others read the member too. What a module
 * exports and also stores in a global when it is loaded is found by the name of the export.
 */
export function chargeStored(
  bill: Bill,
  { target, value, by }: Pick<Write, 'target' | 'value' | 'by'>,
): void {
  const { world, exported } = bill.charging;
  if (!isShared(world, target) || isPutBack(world, value)) return;
  const isOwn = (one: Value): boolean => isHolder(one) && exported.has(one);
  chargeOpen(
    bill,
    valuesIn(world, value).filter((one) => by.kind !== 'load' || !isOwn(one)),
  );
}
