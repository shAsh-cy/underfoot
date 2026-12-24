/** Sorts every miss into a class, from the graph and from what else ran. */
import { isMinified } from '../../src/core/minified.ts';
import type { CodeGraph, Unit } from '../../src/core/model.ts';
import type { Ran } from './reality.ts';

export interface Evidence {
  readonly graph: CodeGraph;
  readonly executed: ReadonlySet<string>;
  readonly missed: ReadonlySet<string>;
}

export interface Cause {
  readonly cause: string;
  readonly detail: string;
}

/** Members that the language calls without a call in the source. */
const IMPLICIT =
  /^(?:\[Symbol\.\w+\]|toString|valueOf|toJSON|next|return|throw|then|get|set|has|apply|construct|ownKeys)$/;

const OPEN_ENDS = {
  computed_call: 'computed member',
  eval: 'generated code',
  dynamic_import: 'dynamic import',
  not_parsed: 'file not parsed',
  no_caller: 'no known caller',
} as const;

function callersOf(graph: CodeGraph, unit: Unit): readonly string[] {
  return [...graph.edges]
    .filter(([, edges]) => edges.some((edge) => edge.to === unit.key))
    .map(([from]) => from);
}

/** An unreadable unit of the same package that ran and was reached, and so may be the caller. */
function openEnd({ graph, executed, missed }: Evidence, unit: Unit): Cause | null {
  for (const [key, cause] of graph.unreadable) {
    if (!executed.has(key) || missed.has(key)) continue;
    const from = graph.units.get(key);
    if (from?.package === unit.package) {
      return { cause: OPEN_ENDS[cause], detail: `perhaps from ${from.id}` };
    }
  }
  return null;
}

const PATH = String.raw`[\w$]+(?:\.[\w$]+|\["\w+"\])*`;

/** `get: function () { return a_1.b; }` and `get b() { return a.b; }`. */
const PASSES_ON = new RegExp(
  String.raw`^(?:get\s[\w$]+\s*|function\s*[\w$]*\s*)?\(\)\s*(?:=>\s*)?(?:\{\s*return\s+${PATH};?\s*\}|${PATH})$`,
);

function withoutUnit(one: Ran, { graph }: Evidence): Cause {
  const { pack } = one;
  if (pack === null) return { cause: 'package not in the graph', detail: '' };
  const text = pack.files.get(one.path) ?? '';
  if (one.path.includes('.min.') || isMinified(text)) return { cause: 'minified file', detail: '' };
  if (PASSES_ON.test(text.slice(one.start, one.end))) {
    return { cause: 'getter that only passes on an export', detail: '' };
  }
  const owner = `${pack.name}@${pack.version}`;
  const loaded = [...graph.units.values()].some(
    (unit) => unit.package === owner && unit.file === one.path,
  );
  return { cause: loaded ? 'no unit for this function' : 'file not loaded', detail: '' };
}

export function causeOf(one: Ran, unit: Unit | null, evidence: Evidence): Cause {
  if (unit === null) return withoutUnit(one, evidence);
  const callers = callersOf(evidence.graph, unit);
  const behind = callers.find((key) => key !== unit.key && evidence.missed.has(key));
  if (behind !== undefined) return { cause: 'behind another miss', detail: `called by ${behind}` };
  const bare = one.name.replace(/^(?:static )?(?:get|set) /, '');
  if (bare !== one.name) return { cause: 'accessor', detail: '' };
  if (IMPLICIT.test(bare)) return { cause: 'called by the language', detail: '' };
  const open = openEnd(evidence, unit);
  if (open !== null) return open;
  return callers.length === 0
    ? { cause: 'no edge leads here', detail: '' }
    : { cause: 'no edge from code that ran', detail: `known caller ${callers[0]}` };
}
