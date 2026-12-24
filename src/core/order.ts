import { type AstNode, nodeAt, nodesAt, staticKey } from './ast.ts';
import type { Check } from './clock.ts';
import { bodyChange, type Difference, lineOf } from './compare.ts';
import { type Holder, isHolder } from './holders.ts';
import { keyOf, keysOf } from './keys.ts';
import type { Linked } from './link.ts';
import { namesOf } from './lost.ts';
import { targetsOfDefinitions } from './meaning.ts';
import { holderOf, holdersBehind, isMaker, membersOf } from './members.ts';
import type { Copy, FileModel, FileUnit, Write } from './program.ts';
import type { Sides } from './same.ts';
import { unwrap } from './shapes.ts';
import { isUnit, type Target } from './targets.ts';
import { valuesOf } from './values.ts';
import { instancesOf, type World } from './world.ts';

/** What a step puts under a name: a unit, or a text for code of someone else. */
type Party = FileUnit | string;

/** One place that gives members to an object, in the order of the source. */
interface Step {
  readonly at: number;
  /** Null when it can be any name. */
  readonly names: readonly string[] | null;
  readonly accessor: 'get' | 'set' | null;
  readonly partiesOf: (name: string) => readonly Party[];
}

type Steps = Map<Holder, Step[]>;

/** For each definition that another one replaces: what replaces it, and under which name. */
type Replaced = Map<Party, Map<Party, string>>;

function addStep(steps: Steps, holder: Holder, step: Step): void {
  const list = steps.get(holder);
  if (list === undefined) steps.set(holder, [step]);
  else list.push(step);
}

const unitsAmong = (targets: readonly Target[]): readonly FileUnit[] => targets.filter(isUnit);

const holdersOf = (world: World, node: AstNode): readonly Holder[] =>
  valuesOf(world, node).filter(isHolder);

/** The members that `Object.assign(target, source)` or `{ ...source }` can bring. */
function copyStep(world: World, source: AstNode): Step {
  const sources = holdersOf(world, source);
  const behind = sources.flatMap((one) => [...holdersBehind(world, one)]).filter(isHolder);
  const partiesOf = (name: string): readonly Party[] =>
    unitsAmong(
      targetsOfDefinitions(
        world,
        sources.flatMap((one) => membersOf(world, one, name).definitions),
      ),
    );
  return { at: source.start, names: behind.flatMap(namesOf), accessor: null, partiesOf };
}

function addWrite(world: World, steps: Steps, write: Write): void {
  const { target, key, value, unit, accessor } = write;
  const parties = unitsAmong(targetsOfDefinitions(world, [{ value, unit, accessor }]));
  const step = { at: value.start, names: keysOf(world, key), accessor, partiesOf: () => parties };
  for (const holder of holdersOf(world, target)) {
    addStep(steps, holder, step);
    // `A.prototype = b` drops every member that was there.
    if (key !== 'prototype' || !isMaker(holder)) continue;
    const maker = unitsAmong(targetsOfDefinitions(world, [definitionOf(holder, value)]));
    const reset: Step = { ...step, names: null, partiesOf: () => maker };
    addStep(steps, instancesOf(world, holder), reset);
  }
}

const definitionOf = (
  { node }: Holder,
  value: AstNode,
): { readonly value: AstNode; readonly unit: null; readonly accessor: null } => ({
  value: node ?? value,
  unit: null,
  accessor: null,
});

function addCopy(world: World, steps: Steps, { target, source, inherits }: Copy): void {
  if (inherits) return;
  const step = copyStep(world, source);
  for (const holder of holdersOf(world, target)) addStep(steps, holder, step);
}

const KINDS: Readonly<Record<string, 'get' | 'set'>> = { get: 'get', set: 'set' };

/** The parts of a literal, which only compete when some of them are spread into it. */
function addLiteral(world: World, steps: Steps, literal: AstNode): void {
  const holder = holderOf(world, literal);
  if (holder.unit === null) return;
  for (const property of nodesAt(literal, 'properties')) {
    const isSpread = property.type === 'SpreadElement';
    const value = nodeAt(property, isSpread ? 'argument' : 'value');
    if (value === null) continue;
    if (isSpread) {
      addStep(steps, holder, copyStep(world, value));
      continue;
    }
    const key = staticKey(property, 'key') ?? keyOf(world, nodeAt(property, 'key'));
    const accessor = KINDS[String(property.kind)] ?? null;
    const unit = world.dataUnits.get(property) ?? null;
    const parties = unitsAmong(targetsOfDefinitions(world, [{ value, unit, accessor }]));
    const names = key === null ? null : [key];
    addStep(steps, holder, { at: property.start, names, accessor, partiesOf: () => parties });
  }
}

/** `mixin(App.prototype)` can add or replace any member. */
function addCall(world: World, steps: Steps, statement: AstNode, copies: readonly Copy[]): void {
  const call = unwrap(nodeAt(statement, 'expression') ?? statement);
  const callee = call.type === 'CallExpression' ? nodeAt(call, 'callee') : null;
  if (callee === null) return;
  const definition = { value: callee, unit: null, accessor: null };
  const units = unitsAmong(targetsOfDefinitions(world, [definition]));
  const parties: readonly Party[] = units.length === 0 ? ['call'] : units;
  const step = { at: call.start, names: null, accessor: null, partiesOf: () => parties };
  const given = nodesAt(call, 'arguments');
  for (const one of given) {
    for (const holder of holdersOf(world, one)) addStep(steps, holder, step);
  }
  // `__export(require('./a'))` has a target of its own.
  for (const { target } of copies.filter(({ by }) => units.includes(by))) {
    const sources = given.map((one) => ({ ...copyStep(world, one), at: call.start }));
    for (const holder of holdersOf(world, target)) {
      for (const source of sources) addStep(steps, holder, source);
    }
  }
}

function stepsIn(world: World, model: FileModel): Steps {
  const steps: Steps = new Map();
  for (const literal of model.literals) addLiteral(world, steps, literal);
  // The order inside of a function is a part of its own code.
  for (const one of model.writes) if (one.by.kind === 'load') addWrite(world, steps, one);
  for (const one of model.copies) if (one.by.kind === 'load') addCopy(world, steps, one);
  const loads = model.units.filter(({ kind }) => kind === 'load');
  const inner = model.copies.filter(({ by }) => by.kind === 'function');
  for (const { parts } of loads) for (const one of parts) addCall(world, steps, one, inner);
  return steps;
}

function note(replaced: Replaced, steps: readonly Step[], name: string): void {
  const last = steps.at(-1);
  if (last === undefined) return;
  for (const step of steps.slice(0, -1)) {
    for (const loser of step.partiesOf(name)) {
      const by = replaced.get(loser) ?? new Map<Party, string>();
      for (const winner of last.partiesOf(name)) if (winner !== loser) by.set(winner, name);
      replaced.set(loser, by);
    }
  }
}

/** A getter and a setter of one name do not replace each other. */
function noteHalves(replaced: Replaced, steps: readonly Step[], name: string): void {
  for (const half of ['get', 'set']) {
    const some = steps.filter(({ accessor }) => (accessor ?? half) === half);
    note(replaced, some, name);
  }
}

/** Names that more than one step gives to an object, each with these steps in their order. */
function competing(steps: readonly Step[]): ReadonlyMap<string, readonly Step[]> {
  const wide = steps.filter(({ names }) => names === null);
  const byName = new Map<string, Step[]>();
  for (const step of steps) {
    for (const name of new Set(step.names ?? [])) {
      const list = byName.get(name);
      if (list === undefined) byName.set(name, [...wide, step]);
      else list.push(step);
    }
  }
  const found = [...byName].filter(([, list]) => list.length > 1);
  return new Map(
    found.map(([name, list]) => [name, [...list].sort((one, other) => one.at - other.at)]),
  );
}

/** Which definitions are replaced by later ones, in files that are not the same in both versions. */
function replacedIn({ world }: Linked, other: Linked, check: Check): Replaced {
  const known = new Set([...other.world.program.files.values()].map(({ model }) => model));
  const replaced: Replaced = new Map();
  for (const { model } of world.program.files.values()) {
    if (known.has(model)) continue;
    for (const steps of stepsIn(world, model).values()) {
      check();
      for (const [name, list] of steps.length > 1 ? competing(steps) : []) {
        noteHalves(replaced, list, name);
      }
    }
  }
  return replaced;
}

/**
 * Definitions of one name on one object that changed places, so that another one is the last. All
 * of them are still there, and only the order says which one counts.
 */
export function compareOrder({ before, after, pairs }: Sides, check: Check): readonly Difference[] {
  const old = replacedIn(before, after, check);
  const earlier = (party: Party): Party | undefined =>
    typeof party === 'string' ? party : pairs.before.get(party);
  return [...replacedIn(after, before, check)].flatMap(([loser, winners]) =>
    [...winners].flatMap(([winner, name]) => {
      const [first, last] = [earlier(winner), earlier(loser)];
      if (first === undefined || last === undefined) return [];
      if (old.get(first)?.has(last) !== true || old.get(last)?.has(first) === true) return [];
      return [winner, loser].flatMap((now): readonly Difference[] => {
        const was = earlier(now);
        if (typeof now === 'string' || was === undefined || typeof was === 'string') return [];
        const change = bodyChange(was, now, lineOf(undefined, was), lineOf(undefined, now));
        return [{ ...change, changes: ['resolves_elsewhere'], names: [name] }];
      });
    }),
  );
}
