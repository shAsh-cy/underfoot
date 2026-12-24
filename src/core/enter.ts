import { chargeAssigned } from './assigned.ts';
import { type Bill, charge, openBill, type Use as Usage } from './bill.ts';
import { chargeDefinition } from './charge.ts';
import { chargeOpen, outcomesOf } from './handover.ts';
import { type Definition, isHolder, type Value } from './holders.ts';
import type { Connected } from './link.ts';
import type { LoadedFile } from './load.ts';
import { chargeHeld, chargeLookup, chargeStep, chargeWhole, settle } from './lookup.ts';
import { targetsOfDefinitions, targetsOfModule, targetsOfStep } from './meaning.ts';
import { moduleMember, moduleValues } from './members.ts';
import type { Use } from './model.ts';
import { type FileUnit, isUnparsed, type ModuleShape } from './program.ts';
import { givenBy, receiversOf } from './receivers.ts';
import type { Grade, UseKind } from './result.ts';
import type { Target } from './targets.ts';
import { definitionValues, memberValues } from './values.ts';
import { givenIn, isCalledByLook, isLookingUse, isOpenUse, methodIn } from './ways.ts';
import { exportsOf, type World } from './world.ts';

/** Charges a whole module, and gives the values that its members are read from. */
function enterModule(bill: Bill, module: ModuleShape, use: Use, usage: Usage): readonly Value[] {
  const { world } = bill.charging;
  const values = moduleValues(world, module);
  const isPart = use.members.length > 0 || usage === 'base';
  if (use.mode === 'require') chargeAssigned(bill, module, 'exact', isPart ? 'base' : usage);
  if (isPart || (use.mode === 'require' && module.assigned.length > 0)) return values;
  chargeWhole(bill, exportsOf(world, module), 'name');
  for (const value of values) chargeHeld(bill, value, 'name');
  return values;
}

/**
 * What an import of one name gives. Node gives all of `module.exports` as the default of a module
 * that is no ES module, and a bundler gives `exports.default` when there is one.
 */
function importedValues(
  world: World,
  module: ModuleShape,
  name: string,
  definitions: readonly Definition[],
): readonly Value[] {
  const named = definitionValues(world, definitions);
  if (name !== 'default' || module.esm) return named;
  return [...new Set([...named, ...moduleValues(world, module)])];
}

/** Charges the way from the module to the value that is used, and gives that value. */
function enterMembers(bill: Bill, module: ModuleShape, use: Use, usage: Usage): readonly Value[] {
  const { world } = bill.charging;
  let values = enterModule(bill, module, use, usage);
  use.members.forEach((name, index) => {
    const part = index === use.members.length - 1 ? usage : 'base';
    if (index === 0 && use.mode === 'import') {
      const { definitions } = moduleMember(world, module, name);
      for (const one of definitions) chargeDefinition(bill, one, 'exact', part);
      if (isUnparsed(module.load)) charge(bill, module.load, 'exact');
      values = importedValues(world, module, name, definitions);
    } else values = chargeStep(bill, values, name, 'exact', part);
  });
  const method = methodIn(use);
  if (method === null) return values;
  return [...new Set([...values, ...chargeStep(bill, values, method, 'exact', usage)])];
}

/** Uses after which code that is not looked at can have the value: `register(View)`, `<View />`. */
const HANDED_ON: ReadonlySet<UseKind> = new Set(['read', 'element']);

type Reading = 'known' | 'open' | 'listed';

/**
 * How much of a value counts for one use. When every export is listed, the members of the whole
 * module are exports of their own.
 */
export function readingOf({ use, members }: Use, isBroad: boolean): Reading {
  if (isBroad) return members.length > 0 ? 'open' : 'listed';
  return HANDED_ON.has(use) ? 'open' : 'known';
}

/** What the whole module has apart from the exports that have a name. */
function chargeUnlisted(bill: Bill, values: readonly Value[]): void {
  const { world } = bill.charging;
  const unnamed = values.filter(isHolder).flatMap(({ dynamic }) => dynamic);
  for (const one of unnamed) chargeDefinition(bill, one, 'name', 'value');
  const results = values.flatMap((one) => outcomesOf(world, one));
  chargeOpen(bill, [...definitionValues(world, unnamed), ...results]);
}

/** What the package does with an object that it gets back is not all known: `show(new Thing())`. */
function chargeReturned(bill: Bill, module: ModuleShape, use: Use): void {
  for (const members of givenIn(use)) {
    const aside = openBill(bill.charging, true);
    const values = enterMembers(aside, module, { ...use, members }, 'base');
    chargeOpen(bill, givenBy(bill.charging.world, values));
  }
}

/** Everything that a bill holds, with the code that filled it while the package was loaded. */
function finish({ loaded, changed }: Connected, bill: Bill): ReadonlyMap<FileUnit, Grade> {
  const units = new Map(settle(bill));
  loaded.charge(units, bill);
  loaded.chargeChanged(units, bill, changed);
  return units;
}

const membersOf = (world: World, owners: readonly Value[], name: string): readonly Value[] =>
  owners.flatMap((owner) => memberValues(world, owner, name));

/**
 * Finds the units that one use enters. `isBroad` stands for users who may do anything with what
 * they get, so that the methods of a result count as well, by name.
 */
export function enterUse(
  connected: Connected,
  { model }: LoadedFile,
  use: Use,
  isBroad: boolean,
): ReadonlyMap<FileUnit, Grade> {
  const { charging } = connected;
  const bill = openBill(charging, true);
  const { module } = model.frame;
  if (use.use === 'import') {
    charge(bill, module.load, 'exact');
    return finish(connected, bill);
  }
  chargeReturned(bill, module, use);
  if (use.memberOnValue === null) {
    const isLooked = isLookingUse(use) && !isCalledByLook(use.members.at(-1));
    const values = enterMembers(bill, module, use, isLooked ? 'base' : 'value');
    if (isLookingUse(use)) return finish(connected, bill);
    const reading = readingOf(use, isBroad);
    if (reading === 'open') chargeOpen(bill, values);
    else if (reading === 'listed') chargeUnlisted(bill, values);
    else if (isOpenUse(use)) chargeOpen(bill, givenBy(charging.world, values));
    return finish(connected, bill);
  }
  // Getting the value is a use of its own, so only the member counts here.
  const values = enterMembers(openBill(charging, true), module, use, 'base');
  const receivers = receiversOf(charging.world, values, use, use.memberOnValue);
  chargeLookup(bill, receivers, use.memberOnValue, 'exact', 'value');
  if (isOpenUse(use)) chargeOpen(bill, membersOf(charging.world, receivers, use.memberOnValue));
  return finish(connected, bill);
}

/** Everything a module gives, for a name that it must have although nothing shows where. */
export function enterAll(
  connected: Connected,
  { model }: LoadedFile,
): ReadonlyMap<FileUnit, Grade> {
  const { charging } = connected;
  const bill = openBill(charging, true);
  const { module } = model.frame;
  charge(bill, module.load, 'name');
  chargeWhole(bill, exportsOf(charging.world, module), 'name');
  for (const value of moduleValues(charging.world, module)) chargeHeld(bill, value, 'name');
  return finish(connected, bill);
}

/** True when a module exports the first name of a use, whatever that gives. */
export function isExported(world: World, { model }: LoadedFile, { members }: Use): boolean {
  const [name] = members;
  const { module } = model.frame;
  if (name === undefined || (name === 'default' && !module.esm)) return true;
  return moduleMember(world, module, name).definitions.length > 0;
}

interface Meaning {
  /** What the used name stands for, in a form that can be compared between two versions. */
  readonly targets: readonly Target[];
  /** Everything that the user gets. Empty for a member of a result. */
  readonly values: readonly Value[];
}

export function meaningOfUse(world: World, { model }: LoadedFile, use: Use): Meaning {
  const { module } = model.frame;
  if (isUnparsed(module.load) || use.use === 'import') {
    return { targets: [module.load], values: [] };
  }
  let values = moduleValues(world, module);
  let targets = targetsOfModule(world, values, module.assigned);
  use.members.forEach((name, index) => {
    const isImported = index === 0 && use.mode === 'import';
    const definitions = isImported ? moduleMember(world, module, name).definitions : [];
    if (definitions.length > 0) {
      targets = targetsOfDefinitions(world, definitions);
      values = importedValues(world, module, name, definitions);
    } else if (!isImported || name !== 'default' || module.esm) {
      targets = targetsOfStep(world, values, name, targets);
      values = values.flatMap((value) => memberValues(world, value, name));
    }
  });
  if (use.memberOnValue === null) return { targets, values };
  const receivers = receiversOf(world, values, use, use.memberOnValue);
  return { targets: targetsOfStep(world, receivers, use.memberOnValue, ['unknown']), values: [] };
}
