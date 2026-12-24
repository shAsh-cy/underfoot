import { nodesAt } from './ast.ts';
import type { UnitEdges } from './edges.ts';
import type { FileUnit } from './program.ts';
import type { Grade } from './result.ts';

/** The code that changes what some other code reads. */
export interface Filled {
  readonly fillers: ReadonlySet<FileUnit>;
  readonly setters: ReadonlySet<FileUnit>;
}

type Edges = ReadonlyMap<FileUnit, UnitEdges>;

/**
 * What a unit runs as far as that shows: known code, and methods that are called by a name. The
 * other edges say that something is handed on, and most of that does not run at once.
 */
function calledIn(edges: Edges, unit: FileUnit): readonly FileUnit[] {
  const one = edges.get(unit);
  if (one === undefined) return [];
  const made = one.makers.flatMap((maker) => [...(edges.get(maker)?.to ?? [])]);
  const known = [...one.runs, ...made].filter(([, grade]) => grade === 'exact');
  return [...known.map(([to]) => to), ...one.called];
}

/** Everything that runs when the modules of a program are loaded, each with what called it. */
function ranAtLoad(
  edges: Edges,
  loads: readonly FileUnit[],
): ReadonlyMap<FileUnit, ReadonlySet<FileUnit>> {
  const callers = new Map(loads.map((unit) => [unit, new Set<FileUnit>()]));
  for (const unit of callers.keys()) {
    for (const to of calledIn(edges, unit)) {
      const known = callers.get(to);
      if (known === undefined) callers.set(to, new Set([unit]));
      else known.add(unit);
    }
  }
  return callers;
}

/** True when what a function does depends on what it is called with. */
const isGiven = ({ info }: FileUnit): boolean =>
  info !== null && (info.usesArguments || nodesAt(info.node, 'params').length > 0);

/**
 * Tells which code stands behind a function that changes something: the function, and whatever
 * calls it with a value. Only what runs while the modules are loaded counts. Any other function
 * changes nothing before a user calls it, and that call is a use of its own.
 */
export class LoadedCode {
  readonly #units: readonly FileUnit[];
  readonly #numbers: ReadonlyMap<FileUnit, number>;
  /** By number: the numbers of the callers, for code that depends on what it is called with. */
  readonly #callers: readonly Int32Array[];
  readonly #known = new Map<string, readonly FileUnit[]>();

  constructor(edges: Edges, loads: readonly FileUnit[]) {
    const ran = ranAtLoad(edges, loads);
    this.#units = [...ran.keys()];
    const numbers = new Map(this.#units.map((unit, index) => [unit, index]));
    this.#numbers = numbers;
    this.#callers = [...ran].map(([unit, callers]) =>
      Int32Array.from(isGiven(unit) ? [...callers].map((one) => numbers.get(one) ?? 0) : []),
    );
  }

  /** Worked out once for each group, because much code reads what the same functions fill. */
  #behind(units: Iterable<FileUnit>): readonly FileUnit[] {
    const found = [...new Set(units)].flatMap((one) => this.#numbers.get(one) ?? []);
    const key = found.join(' ');
    const known = this.#known.get(key);
    if (known !== undefined) return known;
    const isFound = new Uint8Array(this.#units.length);
    for (const one of found) isFound[one] = 1;
    // The list grows while it is walked.
    for (const one of found) {
      for (const by of this.#callers[one] ?? []) {
        if (isFound[by] === 1) continue;
        isFound[by] = 1;
        found.push(by);
      }
    }
    const all = found.flatMap((one) => this.#units[one] ?? []);
    this.#known.set(key, all);
    return all;
  }

  /** Adds the code that filled what other code reads. */
  charge(units: Map<FileUnit, Grade>, { fillers }: Filled): void {
    for (const unit of this.#behind(fillers)) {
      if (unit.kind !== 'load' && !units.has(unit)) units.set(unit, 'name');
    }
  }

  /** Adds changed code whose text alone says what was set. */
  chargeChanged(
    units: Map<FileUnit, Grade>,
    { fillers, setters }: Filled,
    changed: ReadonlySet<FileUnit>,
  ): void {
    if (changed.size === 0) return;
    for (const unit of this.#behind([...fillers, ...setters])) {
      if (changed.has(unit) && !units.has(unit)) units.set(unit, 'name');
    }
    // A literal takes its members from others without calling anything.
    for (const unit of setters) {
      if (unit.kind === 'binding' && changed.has(unit) && !units.has(unit)) units.set(unit, 'name');
    }
  }
}
