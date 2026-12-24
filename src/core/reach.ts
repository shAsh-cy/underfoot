import type { CodeGraph, Edge, ReachFrom } from './model.ts';
import type { Grade } from './result.ts';

/** How a unit was found: from which unit, and by an edge of which grade. */
export interface Arrival {
  readonly from: string | null;
  readonly grade: Grade;
}

/** The units that a walk found, in the order in which it found them. */
export type Arrivals = Pick<ReadonlyMap<string, Arrival>, 'has' | 'get' | 'keys'>;

/** Everything that can be reached from some starts, with a shortest way to each unit. */
export interface Walk {
  readonly exact: Arrivals;
  /** Over edges of both grades. Holds all of `exact`. */
  readonly any: Arrivals;
}

/** Edges in one list. Those of unit `n` lie between the ends of `n - 1` and `n`. */
interface Targets {
  readonly ends: Int32Array;
  readonly list: readonly number[];
}

/** A graph with numbers in place of keys, because one graph is walked from many places. */
interface Numbered {
  readonly keys: readonly string[];
  readonly numbers: ReadonlyMap<string, number>;
  readonly exact: Targets;
  readonly any: Targets;
}

const NUMBERED = new WeakMap<CodeGraph, Numbered>();

function numberedOf(graph: CodeGraph): Numbered {
  const known = NUMBERED.get(graph);
  if (known !== undefined) return known;
  const keys = [...new Set([...graph.units.keys(), ...graph.edges.keys()])];
  const numbers = new Map(keys.map((key, index) => [key, index]));
  const exact = { ends: new Int32Array(keys.length), list: [] as number[] };
  const any = { ends: new Int32Array(keys.length), list: [] as number[] };
  keys.forEach((key, index) => {
    for (const { to, grade } of graph.edges.get(key) ?? []) {
      const target = numbers.get(to);
      if (target === undefined) continue;
      any.list.push(target);
      if (grade === 'exact') exact.list.push(target);
    }
    exact.ends[index] = exact.list.length;
    any.ends[index] = any.list.length;
  });
  const made = { keys, numbers, exact, any };
  NUMBERED.set(graph, made);
  return made;
}

const NOT_FOUND = -2;
const START = -1;

/** One walk over one kind of edges. */
class Spread implements Arrivals {
  readonly #graph: CodeGraph;
  readonly #numbered: Numbered;
  readonly #grades = new Map<number, Grade>();
  readonly #order: number[] = [];
  /** For each unit the number of the one before it. */
  readonly #before: Int32Array;

  constructor(graph: CodeGraph, starts: readonly Edge[], targets: Targets) {
    this.#graph = graph;
    this.#numbered = numberedOf(graph);
    this.#before = new Int32Array(this.#numbered.keys.length).fill(NOT_FOUND);
    for (const { to, grade } of starts) {
      const number = this.#numbered.numbers.get(to);
      if (number === undefined || this.#grades.has(number)) continue;
      this.#grades.set(number, grade);
      this.#before[number] = START;
      this.#order.push(number);
    }
    this.#follow(targets);
  }

  #follow({ ends, list }: Targets): void {
    // The list grows while it is walked, which makes it a queue.
    for (const from of this.#order) {
      const end = ends[from] ?? 0;
      for (let index = ends[from - 1] ?? 0; index < end; index += 1) {
        const to = list[index] ?? 0;
        if (this.#before[to] !== NOT_FOUND) continue;
        this.#before[to] = from;
        this.#order.push(to);
      }
    }
  }

  has(key: string): boolean {
    const number = this.#numbered.numbers.get(key);
    return number !== undefined && this.#before[number] !== NOT_FOUND;
  }

  get(key: string): Arrival | undefined {
    const number = this.#numbered.numbers.get(key);
    const before = number === undefined ? NOT_FOUND : (this.#before[number] ?? NOT_FOUND);
    if (number === undefined || before === NOT_FOUND) return undefined;
    if (before === START) return { from: null, grade: this.#grades.get(number) ?? 'exact' };
    const from = this.#numbered.keys[before] ?? '';
    const edge = this.#graph.edges.get(from)?.find(({ to }) => to === key);
    return { from, grade: edge?.grade ?? 'name' };
  }

  *keys(): MapIterator<string> {
    for (const number of this.#order) yield this.#numbered.keys[number] ?? '';
  }
}

export function walkFrom(graph: CodeGraph, starts: readonly Edge[]): Walk {
  const { exact, any } = numberedOf(graph);
  const certain = starts.filter(({ grade }) => grade === 'exact');
  return { exact: new Spread(graph, certain, exact), any: new Spread(graph, starts, any) };
}

export const reachFrom: ReachFrom = (graph, starts) => {
  const { exact, any } = walkFrom(graph, starts);
  const reached = new Map<string, Grade>();
  for (const key of any.keys()) reached.set(key, exact.has(key) ? 'exact' : 'name');
  return reached;
};

export interface Step {
  readonly key: string;
  readonly grade: Grade;
}

/** The units from a start down to one unit, with the grade of the edge into each. */
export function pathTo(walk: Walk, key: string): readonly Step[] {
  const arrivals = walk.exact.has(key) ? walk.exact : walk.any;
  const path: Step[] = [];
  let at: string | null = key;
  while (at !== null) {
    const arrival: Arrival | undefined = arrivals.get(at);
    if (arrival === undefined) return [];
    path.unshift({ key: at, grade: arrival.grade });
    at = arrival.from;
  }
  return path;
}

/** Every unit from which one of the targets can be reached. */
export function reachingTo(graph: CodeGraph, targets: ReadonlySet<string>): ReadonlySet<string> {
  const sources = new Map<string, string[]>();
  for (const [from, edges] of graph.edges) {
    for (const { to } of edges) {
      const list = sources.get(to);
      if (list === undefined) sources.set(to, [from]);
      else list.push(from);
    }
  }
  const found = new Set(targets);
  for (const key of found) for (const from of sources.get(key) ?? []) found.add(from);
  return found;
}
