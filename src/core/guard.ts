import { type AstNode, nameOf, pushChildren, walkTree } from './ast.ts';
import { enterUse } from './enter.ts';
import { toEdges } from './graph.ts';
import { type Connected, unitKey } from './link.ts';
import type { LoadedFile, Program } from './load.ts';
import type { CodeGraph, Edge, Use } from './model.ts';
import type { FileUnit } from './program.ts';
import { reachingTo, walkFrom } from './reach.ts';
import type { Site } from './sites.ts';

/**
 * True when a way that nobody can follow starts at a call site and can end at a change. A call
 * with a computed name runs some function, so it cannot lead to data that no function reads. Any
 * other open end can run code that is not in the graph at all.
 */
export function isOpen(
  sites: readonly Site[],
  { unparsed }: Program,
  graph: CodeGraph,
  changed: ReadonlySet<string>,
): boolean {
  if (unparsed.length > 0) return true;
  const causes = new Set(
    sites.flatMap(({ unread }) => [...unread].map((key) => graph.unreadable.get(key))),
  );
  if (causes.size === 0) return false;
  if ([...causes].some((cause) => cause !== 'computed_call')) return true;
  return [...reachingTo(graph, changed)].some((key) => graph.units.get(key)?.kind === 'function');
}

/** Someone who has the whole module and can use everything that it gives. */
const wholeUse = ({ specifier, mode }: Entered): Use => ({
  file: '',
  line: 0,
  column: 0,
  name: specifier,
  use: 'read',
  specifier,
  mode,
  members: [],
  memberOnValue: null,
});

/** A module that the user opens, and how. */
export interface Entered extends Pick<Use, 'specifier' | 'mode'> {
  readonly file: LoadedFile;
}

function startsOf(connected: Connected, entered: Entered): readonly Edge[] {
  const units = new Map(enterUse(connected, entered.file, wholeUse(entered), false));
  return toEdges(connected, units.set(entered.file.model.frame.load, 'exact'));
}

/** Where each name stands in a file. Comments and texts do not count. */
function namesIn(program: AstNode): ReadonlyMap<string, readonly AstNode[]> {
  const names = new Map<string, AstNode[]>();
  walkTree<null>(program, null, (node, _, push) => {
    const name = /Identifier$/.test(node.type) ? nameOf(node) : null;
    if (name !== null) {
      const known = names.get(name);
      if (known === undefined) names.set(name, [node]);
      else known.push(node);
    }
    pushChildren(node, null, push);
  });
  return names;
}

/** Code with more mentions than this is not worth a proof that it never runs. */
const MOST_MENTIONS = 20;
const PLAIN = /^[\w$]+$/;
const HIDES_NAMES = new Set(['eval', 'dynamic_import', 'not_parsed']);

const holds = ({ parts }: FileUnit, { start, end }: AstNode): boolean =>
  parts.some((part) => part.start <= start && end <= part.end);

/** Finds functions and variables that certainly never run, because nothing says their name. */
class DeadCode {
  readonly #connected: Connected;
  readonly #names = new Map<LoadedFile, ReadonlyMap<string, readonly AstNode[]>>();
  readonly #hiding = new Map<LoadedFile, boolean>();
  readonly #known = new Map<FileUnit, boolean>();

  constructor(connected: Connected) {
    this.#connected = connected;
  }

  has(unit: FileUnit): boolean {
    let top = unit;
    while (top.parent !== null) top = top.parent;
    const known = this.#known.get(top);
    if (known !== undefined) return known;
    // Two functions that only call each other are both dead.
    this.#known.set(top, true);
    const isDead = this.#isUnused(top);
    this.#known.set(top, isDead);
    return isDead;
  }

  /** The file of a unit that only its name can lead to, or null when something else can. */
  #fileOf(unit: FileUnit): LoadedFile | null {
    const file = this.#connected.homes.get(unit);
    const isPlain = unit.kind !== 'load' && !unit.anonymous && PLAIN.test(unit.name);
    if (file === undefined || !isPlain) return null;
    return this.#isExported(unit, file) || this.#hidesNames(file) ? null : file;
  }

  #isUnused(unit: FileUnit): boolean {
    const file = this.#fileOf(unit);
    if (file === null) return false;
    const mentions = (this.#namesOf(file).get(unit.name) ?? []).filter((one) => !holds(unit, one));
    // `const a = () => {}` has its name outside of the function.
    const isInside = /Declaration$/.test(unit.parts[0]?.type ?? '');
    if (mentions.length > MOST_MENTIONS) return false;
    const tops = file.model.units.filter(({ parent, kind }) => parent === null && kind !== 'load');
    const live = mentions.filter((one) => !tops.some((top) => holds(top, one) && this.has(top)));
    return live.length <= (isInside ? 0 : 1);
  }

  #isExported({ name, parts }: FileUnit, { model }: LoadedFile): boolean {
    const { named, assigned } = model.frame.module;
    const nodes = [...named.values()].map(({ node }) => node);
    return named.has(name) || [...nodes, ...assigned].some((node) => parts.includes(node));
  }

  #hidesNames(file: LoadedFile): boolean {
    const known = this.#hiding.get(file);
    if (known !== undefined) return known;
    const { edges } = this.#connected;
    const isHiding = file.model.units.some((unit) =>
      HIDES_NAMES.has(unit.unreadable?.cause ?? edges.get(unit)?.unreadable ?? ''),
    );
    this.#hiding.set(file, isHiding);
    return isHiding;
  }

  #namesOf(file: LoadedFile): ReadonlyMap<string, readonly AstNode[]> {
    const known = this.#names.get(file) ?? namesIn(file.model.program);
    this.#names.set(file, known);
    return known;
  }
}

/**
 * The changed units that nothing leads to: no export of the modules in use, and not the code that
 * runs while they are loaded. The way to them may have been lost, so nobody can say that a call
 * does not reach them. Code that certainly never runs is left out.
 */
export function unitsWithoutCaller(
  connected: Connected,
  graph: CodeGraph,
  entered: readonly Entered[],
  changed: ReadonlySet<string>,
): readonly string[] {
  const { any } = walkFrom(
    graph,
    entered.flatMap((one) => startsOf(connected, one)),
  );
  const lost = [...changed].filter((key) => graph.units.has(key) && !any.has(key));
  if (lost.length === 0) return [];
  const units = new Map([...connected.changed].map((unit) => [unitKey(connected, unit), unit]));
  const dead = new DeadCode(connected);
  return lost.filter((key) => {
    const unit = units.get(key);
    return unit === undefined || !dead.has(unit);
  });
}
