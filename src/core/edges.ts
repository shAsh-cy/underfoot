import { type AstNode, isClass, nodeAt, nodesAt, staticKey } from './ast.ts';
import { addAll, type Bill, type Charging, charge, openBill, type Use } from './bill.ts';
import { chargeValue } from './charge.ts';
import { chargeConstruct, chargeMaker } from './construct.ts';
import { runsAtLoad } from './effects.ts';
import { exposeValue } from './exposed.ts';
import { spreadOf } from './given.ts';
import { chargeGiven, chargeHandedOver, chargeOpen, chargeStored } from './handover.ts';
import { type Holder, isFixedValue, isHolder } from './holders.ts';
import { isIdle, usedMakers } from './idle.ts';
import { keyOf } from './keys.ts';
import { isForgotten, leaving } from './leaving.ts';
import type { Program } from './load.ts';
import type { Filled } from './loaded.ts';
import { calledByName, chargeByName, chargeComputed, chargeNames, settle } from './lookup.ts';
import { homeOf, siteOf, unitOfCode } from './marks.ts';
import { holderOf } from './members.ts';
import type { Copy, Fact, FactKind, FileModel, FileUnit, FunctionInfo, Write } from './program.ts';
import { chargeConversions, chargeJoined, chargeText, protocol } from './protocols.ts';
import { chargeReflected } from './reflected.ts';
import type { Grade, UnreadableCause } from './result.ts';
import { chargeCopiedGetters, chargeGetters, chargeSetters } from './setters.ts';
import { unwrap } from './shapes.ts';
import { isCounter, isOpaque, unreadableIn } from './unread.ts';
import { valuesOf } from './values.ts';

export interface UnitEdges {
  readonly to: Map<FileUnit, Grade>;
  /** Why a call in the unit cannot be followed. */
  readonly unreadable: UnreadableCause | null;
  /**
   * The part that can run as soon as the unit does. Functions that are only kept or given back
   * are left out.
   */
  readonly runs: ReadonlyMap<FileUnit, Grade>;
  /** Units whose kept functions run as well, because this unit uses what they gave. */
  readonly makers: readonly FileUnit[];
  /** Code that changes something which the unit reads. */
  readonly filled: Filled;
  /** Functions that a call without a known callee can mean, by the name of the method. */
  readonly called: ReadonlySet<FileUnit>;
  /** Names that the unit looks up without knowing the value. */
  readonly guessed: ReadonlySet<string>;
}

type Handle = (bill: Bill, node: AstNode, unit: FileUnit) => void;

const chargeInline: Handle = (bill, node) => {
  const { world } = bill.charging;
  if (isClass(node)) chargeConstruct(bill, [holderOf(world, node)], 'exact');
  else charge(bill, unitOfCode(node), 'exact');
};

const chargeNew: Handle = (bill, node) => {
  if (node.type === 'Super') {
    const receiver = homeOf(node)?.info?.receiver;
    const parent = receiver?.on === 'class' ? nodeAt(receiver.node, 'superClass') : null;
    if (parent !== null) chargeMaker(bill, parent);
    return;
  }
  chargeValue(bill, node, 'exact', 'base');
  chargeMaker(bill, node);
};

const chargeLoad: Handle = (bill, node) => {
  const site = siteOf(node);
  const target = site === null ? undefined : bill.charging.world.program.targets.get(site);
  if (target?.to === 'file') charge(bill, target.file.model.frame.load, 'exact');
};

const chargeSetter: Handle = (bill, node) => {
  const object = nodeAt(node, 'object');
  if (object !== null) chargeSetters(bill, object, keyNode(node));
};

const keyNode = (member: AstNode): AstNode | string | null => {
  const key = nodeAt(member, 'property');
  if (key === null || member.computed === true) return key;
  const name = String(key.name);
  return key.type === 'PrivateIdentifier' ? `#${name}` : name;
};

const computed =
  (use: Use): Handle =>
  (bill, node) => {
    const { world } = bill.charging;
    const object = nodeAt(node, 'object');
    const key = nodeAt(node, 'property');
    if (object === null || key === null) return;
    if (keyOf(world, key) !== null) chargeValue(bill, node, 'exact', use);
    else {
      chargeComputed(bill, object, 'exact', use);
      if (!isCounter(key) && valuesOf(world, object).some((one) => isOpaque(world, one))) {
        chargeGetters(bill, false);
      }
    }
  };

/** Built-in code calls some methods of what it gets, and other code can call all of them. */
const chargeCall: Handle = (bill, call) => {
  chargeConversions(bill, call);
  chargeReflected(bill, call);
  if (!isForgotten(bill.charging.world, call)) {
    for (const one of nodesAt(call, 'arguments')) exposeValue(bill, spreadOf(one));
  }
  chargeHandedOver(bill, call);
};

const chargePassed: Handle = (bill, node) => {
  chargeValue(bill, node, 'exact', 'value');
  exposeValue(bill, node);
};

/** `({ a }) => {}` reads `a` of a value that is not known. */
const chargeTaken: Handle = (bill, property) => {
  const key = staticKey(property, 'key') ?? keyOf(bill.charging.world, nodeAt(property, 'key'));
  if (key !== null) chargeByName(bill, key, 'value');
  else chargeGetters(bill, false);
};

const HANDLERS: Readonly<Record<FactKind, Handle>> = {
  value: chargePassed,
  call: (bill, node) => chargeValue(bill, node, 'exact', 'call'),
  base: (bill, node) => chargeValue(bill, node, 'exact', 'base'),
  construct: chargeNew,
  handover: chargeCall,
  given: chargeGiven,
  inline: chargeInline,
  defined: (bill, node) => {
    charge(bill, bill.charging.world.classes.get(node)?.unit ?? null, 'exact');
  },
  // What happens to the object is looked at together with the rest that leaves.
  made: () => {},
  // Only says that the functions which the call gave run now.
  result: () => {},
  // Only says what happens to an argument, which is charged to whoever gives it.
  param: () => {},
  computed: computed('value'),
  computed_call: computed('call'),
  computed_test: computed('base'),
  names: (bill, node) => chargeNames(bill, valuesOf(bill.charging.world, node), 'exact'),
  load: chargeLoad,
  set: chargeSetter,
  coerce: chargeText,
  iterate: protocol('@@iterator', '@@asyncIterator'),
  await: protocol('then'),
  dispose: protocol('@@dispose', '@@asyncDispose'),
  joined: chargeJoined,
  taken: chargeTaken,
  instance_test: protocol('@@hasInstance'),
};

/**
 * True when a value stored here is found again by reading the member. Values stored on a local
 * object are charged at once, because that object can go anywhere.
 */
function isFoundAgain(bill: Bill, target: AstNode): boolean {
  const values = valuesOf(bill.charging.world, target);
  if (values.length === 0) return false;
  return values.every((value) => {
    if (value.kind === 'host' || value.kind === 'heirs') return true;
    if (!isHolder(value)) return false;
    return value.kind !== 'object' || value.unit !== null;
  });
}

/** True when others find the value only by asking for the member of this one object. */
const isFixed = ({ charging }: Bill, target: AstNode): boolean => {
  const values = valuesOf(charging.world, target);
  return values.length > 0 && values.every(isFixedValue);
};

function chargeWrite(bill: Bill, write: Write): void {
  chargeStored(bill, write);
  if (write.accessor === null) chargeSetters(bill, write.target, write.key);
  if (write.key === 'prototype' || !isFixed(bill, write.target)) exposeValue(bill, write.value);
  if (isFoundAgain(bill, write.target)) return;
  charge(bill, write.unit, 'exact');
  chargeValue(bill, write.value, 'exact', 'value');
}

function chargeCopy(bill: Bill, copy: Copy): void {
  const { target, source: value, by } = copy;
  chargeValue(bill, value, 'exact', 'base');
  if (!isFixed(bill, target)) exposeValue(bill, value);
  if (copy.inherits) {
    const { world } = bill.charging;
    // An object of someone else keeps the prototype that it is given, and any member of it can run.
    if (!valuesOf(world, target).some(isHolder)) chargeOpen(bill, valuesOf(world, value));
    chargeStored(bill, { target, value, by });
    return;
  }
  chargeSetters(bill, target, null);
  chargeCopiedGetters(bill, value);
  if (isFoundAgain(bill, target)) return;
  // Nothing in a literal runs when it is copied, and whoever calls a member finds it there.
  const isLiteral = unwrap(value).type === 'ObjectExpression';
  chargeValue(bill, value, isLiteral ? 'name' : 'exact', 'value');
}

/** The code that loads a site while the module loads, or null when a call has to do it. */
function loaderOf(info: FunctionInfo | null, fallback: FileUnit): FileUnit | null {
  for (let at = info; at !== null; at = at.parent) if (at.frame === null) return null;
  return info?.frame?.load ?? fallback;
}

/** Variables of a module that are filled by a call, which runs when the module is loaded. */
export function filledAtLoad({ units, classes }: FileModel): readonly FileUnit[] {
  const fields = new Set([...classes.values()].flatMap((one) => one.fields));
  return units.filter((unit) => !fields.has(unit) && runsAtLoad(unit));
}

/** Edges between the modules of a program, from one `load` unit to the next. */
export function loadEdges(program: Program): ReadonlyMap<FileUnit, readonly FileUnit[]> {
  const edges = new Map<FileUnit, FileUnit[]>();
  for (const { model } of program.files.values()) {
    for (const site of model.sites) {
      const target = program.targets.get(site);
      const from = loaderOf(site.info, model.frame.load);
      if (from === null || target?.to !== 'file') continue;
      const list = edges.get(from) ?? [];
      list.push(target.file.model.frame.load);
      edges.set(from, list);
    }
  }
  return edges;
}

export interface Stores {
  readonly writes: ReadonlyMap<FileUnit, readonly Write[]>;
  readonly copies: ReadonlyMap<FileUnit, readonly Copy[]>;
}

const splitIdle = ({ world, active }: Charging, { facts }: FileUnit): readonly Fact[][] => {
  const [running, idle] = [[], []] as [Fact[], Fact[]];
  for (const fact of facts) (isIdle(world, fact.handed, active) ? idle : running).push(fact);
  return [running, idle];
};

/** Works out once what the methods of an object lead to. */
function openedFor(charging: Charging, object: Holder): Bill {
  const known = charging.found.get(object);
  if (known !== undefined) return known;
  const bill = openBill(charging);
  charging.found.set(object, bill);
  chargeOpen(bill, [object]);
  return bill;
}

/** Whoever has an object can call its methods, whenever that is. */
function chargeLeaving(bill: Bill, objects: readonly Holder[]): ReadonlyMap<FileUnit, Grade> {
  for (const one of objects) bill.made.add(one);
  settle(bill);
  // The list grows while it is walked, because one object can lead to the next.
  for (const one of bill.made) {
    addAll(bill, openedFor(bill.charging, one));
    settle(bill);
  }
  return bill.units;
}

/** Every unit that one unit can run or read. */
export function edgesOf(
  charging: Charging,
  unit: FileUnit,
  stores: Stores,
  loads: readonly FileUnit[],
): UnitEdges {
  const bill = openBill(charging);
  const [running = [], idle = []] = splitIdle(charging, unit);
  const handle = ({ kind, node }: Fact): void => HANDLERS[kind](bill, node, unit);
  running.forEach(handle);
  const writes = stores.writes.get(unit) ?? [];
  for (const write of writes) chargeWrite(bill, write);
  const copies = stores.copies.get(unit) ?? [];
  for (const copy of copies) chargeCopy(bill, copy);
  for (const load of loads) charge(bill, load, 'exact');
  const called = calledByName(bill);
  const runs = new Map(settle(bill));
  idle.forEach(handle);
  const stored = [
    ...writes.map(({ target, value }) => ({ target, value })),
    ...copies.map(({ target, source }) => ({ target, value: source })),
  ].filter(({ target }) => !isFoundAgain(bill, target));
  const values = stored.map(({ value }) => value);
  const to = new Map(chargeLeaving(bill, leaving(charging, unit, values)));
  for (const units of [runs, to]) units.delete(unit);
  return {
    to,
    runs,
    filled: bill,
    called,
    makers: usedMakers(charging.world, unit, running),
    unreadable: unreadableIn(charging.world, unit),
    guessed: new Set([...bill.guesses.values()].map(({ name }) => name)),
  };
}
