import type { Fillers } from './fillers.ts';
import type { GivenArguments } from './given.ts';
import type { Heirs, Holder } from './holders.ts';
import type { NameIndex } from './names.ts';
import type { FileUnit, Variable } from './program.ts';
import type { Grade } from './result.ts';
import type { StoredCode } from './stored.ts';
import type { World } from './world.ts';

/** What is needed to find the units behind a value. */
export interface Charging {
  readonly world: World;
  readonly names: NameIndex;
  /** Objects that take over the members of another one, at any distance. */
  readonly derived: ReadonlyMap<Holder, readonly Holder[]>;
  /** Names whose value is called, stored or passed on somewhere. */
  readonly active: ReadonlySet<Variable>;
  /** Parameters that a function passes on, stores or gives back. */
  readonly passed: ReadonlySet<Variable>;
  readonly given: GivenArguments;
  /** The code that changes a variable, an object or the value of a member. */
  readonly fillers: Fillers;
  /** Functions that objects and variables keep to call them later. */
  readonly stored: StoredCode;
  /** What the modules export as a whole. */
  readonly exported: ReadonlySet<Holder>;
  /** Objects that some code gets as a whole, with every member. */
  readonly whole: Set<Holder>;
  /** Objects that go to a place where their readers do not know them. */
  readonly exposed: Set<Holder>;
  /** What names, objects and lists of objects led to that were looked up before. Emptied when one is revealed. */
  readonly found: Map<string | Holder | Heirs | readonly Holder[], Bill>;
}

/**
 * How a value is used. `value`: it is passed on, and may be called later. `call`: it is called
 * here, so data cannot be meant. `base`: only a member of it is wanted, so a function that is
 * merely looked at does not count.
 */
export type Use = 'value' | 'call' | 'base';

const USES: readonly Use[] = ['value', 'call', 'base'];

/** A member that is read from a value which is not known. */
export interface Guess {
  readonly name: string;
  readonly use: Use;
}

/** The units one piece of code uses, with the best grade of each. */
export interface Bill {
  readonly charging: Charging;
  readonly units: Map<FileUnit, Grade>;
  readonly visits: Map<object, number>;
  /** Names that are looked up without knowing the value. `settle` finds their units. */
  readonly guesses: Map<string, Guess>;
  /** Names among them whose units were added. */
  readonly settled: Set<string>;
  /** Objects that were found by a name alone. Nothing shows where they go from there. */
  readonly made: Set<Holder>;
  /** Code that changes something which is read here, in a way that depends on what it runs. */
  readonly fillers: Set<FileUnit>;
  /** The same for code that sets something to plain data, so only its own text counts. */
  readonly setters: Set<FileUnit>;
  /** Code of the user got the value from the package, so `value.map` is rarely a built-in. */
  readonly isUser: boolean;
}

export function openBill(charging: Charging, isUser = false): Bill {
  return {
    charging,
    units: new Map(),
    visits: new Map(),
    guesses: new Map(),
    settled: new Set(),
    made: new Set(),
    fillers: new Set(),
    setters: new Set(),
    isUser,
  };
}

export function charge(bill: Bill, unit: FileUnit | null, grade: Grade): void {
  if (unit === null || bill.units.get(unit) === 'exact') return;
  bill.units.set(unit, grade);
  const frame = unit.info?.frame;
  // Calling a library factory again runs everything it sets up.
  if (frame?.kind === 'factory') for (const inner of frame.units) charge(bill, inner, grade);
}

/** Adds what other code was found to use. */
export function addAll(bill: Bill, found: Bill): void {
  const { units, guesses } = bill;
  for (const unit of found.units.keys()) if (!units.has(unit)) units.set(unit, 'name');
  for (const [key, guess] of found.guesses) if (!guesses.has(key)) guesses.set(key, guess);
  for (const one of found.made) bill.made.add(one);
  for (const one of found.fillers) bill.fillers.add(one);
  for (const one of found.setters) bill.setters.add(one);
}

/** True for the first visit in this manner. A visit by name does not hide a later exact one. */
export function isFirst(bill: Bill, key: object, grade: Grade, use: Use): boolean {
  const bit = (grade === 'exact' ? 1 : 2) << (2 * USES.indexOf(use));
  const known = bill.visits.get(key) ?? 0;
  if ((known & bit) !== 0) return false;
  bill.visits.set(key, known | bit);
  return true;
}
