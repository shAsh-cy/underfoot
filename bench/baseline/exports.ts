import type { ImportMode, PackageFiles } from '../../src/core/model.ts';
import { parseFile } from '../../src/core/parse.ts';
import { isReadable } from './crude.ts';
import { mainFile, relativeFile } from './entry.ts';
import { exportFacts, type Fact } from './shapes.ts';

/** Exported name to the names at which the crude graph starts for it. */
export type Exports = ReadonlyMap<string, ReadonlySet<string>>;

function factsOf(pack: PackageFiles, file: string): readonly Fact[] {
  const outcome = isReadable(file) ? parseFile(file, pack.files.get(file) ?? '') : null;
  return outcome?.status === 'parsed' ? exportFacts(outcome.program) : [];
}

function add(into: Map<string, Set<string>>, name: string, starts: Iterable<string>): void {
  const known = into.get(name) ?? new Set([name]);
  for (const one of starts) known.add(one);
  into.set(name, known);
}

function addFacts(facts: readonly Fact[], into: Map<string, Set<string>>): void {
  const wholes = new Set(facts.flatMap((fact) => (fact.kind === 'whole' ? [fact.name] : [])));
  for (const fact of facts) {
    if (fact.kind === 'name') add(into, fact.name, fact.starts);
    if (fact.kind === 'property' && wholes.has(fact.owner)) add(into, fact.name, fact.starts);
  }
}

/**
 * Exports of the main entry, read from the form of the code and followed through files of the
 * same package. Null when there is no entry that can be read.
 */
export function crudeExports(pack: PackageFiles, mode: ImportMode): Exports | null {
  const entry = mainFile(pack, mode);
  if (entry === null || !isReadable(entry)) return null;
  const found = new Map<string, Set<string>>();
  const files = new Set([entry]);
  for (const file of files) {
    const facts = factsOf(pack, file);
    addFacts(facts, found);
    for (const fact of facts) {
      const next = fact.kind === 'all' ? relativeFile(pack, file, fact.from) : null;
      if (next !== null) files.add(next);
    }
  }
  found.delete('__esModule');
  return found;
}
