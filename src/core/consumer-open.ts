import { isNode, nameOf } from './ast.ts';
import { type Emitter, useAt } from './consumer-emit.ts';
import { evalIn, loadsUnknown, namedBy, nameTextOf } from './consumer-loaders.ts';
import { awaited } from './consumer-values.ts';
import type { Visit } from './consumer-walk.ts';
import type { Use } from './model.ts';

/** Uses of the package that no value in the file shows. All of what they name counts. */

const WHOLE = { mode: 'require', members: [], memberOnValue: null } as const;

/** Texts that can be the name under which the file loads the package. */
function* usesOfTexts({ facts, inPackage, packageName }: Emitter): Generator<Use> {
  for (const visit of facts.texts) {
    const text = nameTextOf(visit, facts);
    const named = text === null ? null : namedBy(text, packageName);
    const specifier = named === null ? null : inPackage(facts.path, named);
    if (specifier === null) continue;
    const part = { ...WHOLE, specifier, name: specifier };
    yield useAt(facts.path, visit.node, { ...part, use: 'import' });
    yield useAt(facts.path, visit.node, { ...part, use: 'read' });
  }
}

/** The code that `eval` runs can use every variable of the file. */
function* usesOfEval({ facts, run }: Emitter, { node }: Visit): Generator<Use> {
  for (const value of facts.cells.flatMap((cell) => run.world.valuesOf(cell)).map(awaited)) {
    if (value.kind !== 'entry') continue;
    const name = nameOf(node.callee) ?? 'eval';
    yield useAt(facts.path, node, { ...value, name, use: 'read', memberOnValue: null });
  }
}

/** `export * from 'p'` and `export import run = lib.run` hand on what they name. */
function* usesHandedOn({ facts, inPackage, run }: Emitter, visit: Visit): Generator<Use> {
  const { node, parent, scope } = visit;
  const { source, moduleReference: target } = node;
  if (node.type === 'ExportAllDeclaration' && node.exportKind !== 'type' && isNode(source)) {
    const specifier = inPackage(facts.path, String(source.value));
    if (specifier === null) return;
    const part = { ...WHOLE, mode: 'import', specifier, name: specifier } as const;
    yield useAt(facts.path, node, { ...part, use: 'read' });
  }
  if (parent?.node.type !== 'ExportNamedDeclaration' || !isNode(target)) return;
  for (const value of run.evaluate(target, scope)) {
    if (value.kind !== 'entry') continue;
    const name = value.members.at(-1) ?? value.specifier;
    yield useAt(facts.path, node, { ...value, name, use: 'read', memberOnValue: null });
  }
}

export function emitOpen(emitter: Emitter): void {
  const { facts, looks } = emitter;
  if (loadsUnknown(facts)) looks.push(...usesOfTexts(emitter));
  const call = evalIn(facts);
  if (call !== null) looks.push(...usesOfEval(emitter, call));
  for (const visit of facts.visits) looks.push(...usesHandedOn(emitter, visit));
}
