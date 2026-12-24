import { type Emitter, emitFile } from './consumer-emit.ts';
import { Escapes, noteEscapes } from './consumer-escape.ts';
import { emitOpen } from './consumer-open.ts';
import { PackageWorld } from './consumer-world.ts';
import type { FindUses, SourceFile, Use } from './model.ts';
import { joinUses } from './ways.ts';

const QUOTES = ["'", '"', '`'];
const BLOCK = /^(?:\s|\/\*[^*]{0,200}\*\/|\()*/;

/** Whether a file writes the package name as a string, alone or with a path behind it. */
function writes(text: string, name: string): boolean {
  if (!text.includes(name)) return false;
  return (
    text.includes(`node_modules/${name}`) ||
    QUOTES.some((quote) => text.includes(quote + name + quote) || text.includes(`${quote}${name}/`))
  );
}

/** Specifiers in a file, read without parsing it. It can list too many, never too few. */
function* specifiersIn(text: string): Generator<string> {
  for (const { index, 0: keyword } of text.matchAll(/\b(?:from|import|require)\b/g)) {
    const start = index + keyword.length;
    const rest = text.slice(start, start + 1_000).replace(BLOCK, '');
    const quote = rest[0] ?? '';
    const end = QUOTES.includes(quote) ? rest.indexOf(quote, 1) : -1;
    if (end > 0) yield rest.slice(1, end);
  }
}

/** Files by the repository files that they import. */
function importersIn(files: readonly SourceFile[], world: PackageWorld): Map<string, string[]> {
  const importers = new Map<string, string[]>();
  for (const { path, text } of files) {
    for (const specifier of new Set(specifiersIn(text))) {
      const target = world.localPath(path, specifier);
      if (target === null) continue;
      const known = importers.get(target);
      if (known === undefined) importers.set(target, [path]);
      else known.push(path);
    }
  }
  return importers;
}

/** Adds files that get the package from another file, until there are no more. */
function followExports(files: readonly SourceFile[], world: PackageWorld): void {
  const followed = new Set<string>();
  let importers: Map<string, string[]> | null = null;
  for (;;) {
    world.settle();
    const providers = world.included.filter(
      (facts) => !followed.has(facts.path) && world.provides(facts),
    );
    if (providers.length === 0) return;
    importers ??= importersIn(files, world);
    for (const { path } of providers) {
      followed.add(path);
      for (const importer of importers.get(path) ?? []) {
        if (!world.has(importer)) world.include(importer);
      }
    }
  }
}

const compare = (one: string | number, other: string | number): number =>
  one < other ? -1 : one > other ? 1 : 0;

const identity = (use: Use): string =>
  JSON.stringify([use.use, use.name, use.specifier, use.mode, use.members, use.memberOnValue]);

const isAt = (one: Use, other: Use): boolean =>
  one.file === other.file && one.line === other.line && one.column === other.column;

function inOrder(uses: readonly Use[]): readonly Use[] {
  const sorted = uses
    .map((use) => ({ use, id: identity(use) }))
    .sort(
      (one, other) =>
        compare(one.use.file, other.use.file) ||
        compare(one.use.line, other.use.line) ||
        compare(one.use.column, other.use.column) ||
        compare(one.id, other.id),
    );
  const kept: { use: Use; readonly id: string }[] = [];
  for (const one of sorted) {
    const previous = kept.at(-1);
    if (previous === undefined || previous.id !== one.id || !isAt(previous.use, one.use)) {
      kept.push(one);
    } else previous.use = joinUses(previous.use, one.use);
  }
  return kept.map(({ use }) => use);
}

export const findUses: FindUses = (consumer, packageName) => {
  const files = [...consumer.files].sort((one, other) => compare(one.path, other.path));
  const world = new PackageWorld(consumer, packageName);
  const direct = files.filter(({ text }) => writes(text, packageName));
  const unparsed = direct.filter(({ path }) => !world.include(path)).map(({ path }) => path);
  followExports(files, world);
  const uses: Use[] = [];
  const typeUses: Use[] = [];
  const looks: Use[] = [];
  const escapes = new Escapes();
  for (const facts of world.included) {
    const emitter: Emitter = {
      packageName,
      run: world.run,
      facts,
      inPackage: (from, specifier) => world.inPackage(from, specifier),
      uses,
      typeUses,
      looks,
    };
    emitFile(emitter);
    emitOpen(emitter);
    noteEscapes(world.run, facts, escapes);
  }
  if (world.isCut) escapes.cut();
  const marked = uses.map((use) => escapes.mark(use));
  return {
    uses: inOrder(marked),
    typeUses: inOrder(typeUses),
    looks: inOrder(looks),
    unparsed,
  };
};
