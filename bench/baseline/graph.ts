/**
 * The crude graph in the form of the real one, so that every measurement can run before the
 * real engine is there. It knows one grade, `name`, and no unreadable units.
 */
import type { BuildGraph, Edge, PackageFiles, ReachFrom, Unit, Use } from '../../src/core/model.ts';
import { type NamedFunction, namedFunctions } from './crude.ts';
import { crudeExports } from './exports.ts';

const byName = (to: string): Edge => ({ to, grade: 'name' });

interface Node {
  readonly unit: Unit;
  readonly mentions: ReadonlySet<string>;
}

function nodesOf(pack: PackageFiles): readonly Node[] {
  const seen = new Map<string, number>();
  const owner = `${pack.name}@${pack.version}`;
  return namedFunctions(pack).map((one: NamedFunction) => {
    const place = `${one.file}#${one.name}`;
    const count = (seen.get(place) ?? 0) + 1;
    seen.set(place, count);
    const id = count === 1 ? place : `${place}:${count}`;
    const { file, line, start, end, mentions } = one;
    const label = `${one.name}()`;
    const key = `${owner}/${id}`;
    return {
      unit: { key, package: owner, id, label, kind: 'function', file, line, start, end },
      mentions,
    };
  });
}

/** Names at which one use enters its package. */
export function namesOfUse(packages: readonly PackageFiles[], use: Use): ReadonlySet<string> {
  const pack = packages.find(
    ({ name }) => use.specifier === name || use.specifier.startsWith(`${name}/`),
  );
  const listed = pack === undefined ? null : crudeExports(pack, use.mode);
  const members = use.members.length > 0 ? use.members : ['default'];
  const names = new Set(use.memberOnValue === null ? members : [use.memberOnValue]);
  for (const name of [...names]) for (const start of listed?.get(name) ?? []) names.add(start);
  return names.add(use.specifier.slice(use.specifier.lastIndexOf('/') + 1));
}

export const crudeGraph: BuildGraph = (packages) => {
  const nodes = packages.flatMap(nodesOf);
  const named = Map.groupBy(nodes, ({ unit }) => unit.label);
  const edgesTo = (names: Iterable<string>): readonly Edge[] =>
    [...names].flatMap((name) =>
      (named.get(`${name}()`) ?? []).map(({ unit }) => byName(unit.key)),
    );
  return {
    units: new Map(nodes.map(({ unit }) => [unit.key, unit])),
    edges: new Map(nodes.map(({ unit, mentions }) => [unit.key, edgesTo(mentions)])),
    unreadable: new Map(),
    enter: (use) => edgesTo(namesOfUse(packages, use)),
  };
};

export const crudeReach: ReachFrom = (graph, starts) => {
  const reached = new Map(starts.map(({ to }) => [to, 'name' as const]));
  for (const key of reached.keys()) {
    for (const { to } of graph.edges.get(key) ?? []) reached.set(to, 'name');
  }
  return reached;
};
