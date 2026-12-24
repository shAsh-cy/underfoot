import { type Declarations, readDeclarations } from './declarations.ts';
import { compareParts, type Difference } from './declarations-compare.ts';
import { declarationEntry } from './declarations-entry.ts';
import { isGone, locateEntry } from './locate.ts';
import type { CompareSurface, SurfaceInput, Use } from './model.ts';
import type { Place, SurfaceFinding } from './result.ts';

const compare = (one: string | number, other: string | number): number =>
  one < other ? -1 : one > other ? 1 : 0;

/** Each line once, in order. */
function placesOf(uses: readonly Place[]): readonly Place[] {
  const places = new Map(uses.map(({ file, line }) => [`${file}:${line}`, { file, line }]));
  return [...places.values()].sort(
    (one, other) => compare(one.file, other.file) || compare(one.line, other.line),
  );
}

/** Import lines when there are any, because that is where the name has to be corrected. */
function importLines(uses: readonly Use[]): readonly Place[] {
  const lines = uses.filter((use) => use.use === 'import');
  return placesOf(lines.length > 0 ? lines : uses);
}

/** A use, and whether the code only names it as a type. */
type TypedUse = Use & { readonly asType: boolean };

function groupBy<One extends Use>(
  uses: readonly One[],
  keyOf: (use: One) => string,
): readonly (readonly [string, readonly One[]])[] {
  const groups = Map.groupBy(uses, keyOf);
  return [...groups].sort(([one], [other]) => compare(one, other));
}

const firstName = (use: Use): string =>
  JSON.stringify([use.specifier, use.mode, use.members[0] ?? null]);

const wholeName = (use: TypedUse): string =>
  JSON.stringify([use.specifier, use.mode, use.members, use.memberOnValue, use.asType]);

/**
 * Names that the old version exported and the new one does not. When the new declarations still
 * have the name, the two sources disagree, and a false alarm is worse than a missing line.
 */
function removedExports(
  { before, after, exportNames }: SurfaceInput,
  uses: readonly Use[],
  declared: Declarations,
): readonly SurfaceFinding[] {
  return groupBy(uses, firstName).flatMap(([, group]) => {
    const [use] = group;
    const name = use?.members[0];
    if (use === undefined || name === undefined) return [];
    const { specifier, mode } = use;
    if (exportNames(before, specifier, mode)?.has(name) !== true) return [];
    if (exportNames(after, specifier, mode)?.has(name) !== false) return [];
    if (declared.find(specifier, mode, [name]).length > 0) return [];
    const uses = importLines(group);
    return [{ change: 'removed_export', specifier, name, before: null, after: null, uses }];
  });
}

const wholeEntry = (use: Use): string => JSON.stringify([use.specifier, use.mode]);

/**
 * Imports that open a file in the old version and cannot open one in the new version. As above,
 * declarations that still know the import are believed.
 */
function removedEntries(
  { before, after }: SurfaceInput,
  uses: readonly Use[],
): readonly SurfaceFinding[] {
  // Without code of the user, no file imports anything.
  const written = uses.filter(({ file }) => file !== '');
  return groupBy(written, wholeEntry).flatMap(([, group]) => {
    const [use] = group;
    if (use === undefined) return [];
    const { specifier, mode } = use;
    const old = locateEntry(before, specifier, mode);
    if (old.status === 'missing' || !isGone(after, specifier, mode)) return [];
    if (declarationEntry(after, specifier, mode) !== null) return [];
    const change = 'removed_export' as const;
    const uses = importLines(group);
    return [{ change, specifier, name: specifier, before: old.path, after: null, uses }];
  });
}

/** `default` says nothing to a reader when a member of it was used. */
function titleOf({ members, memberOnValue }: Use): string {
  const own = members[0] === 'default' && members.length > 1 ? members.slice(1) : members;
  return [...own, ...(memberOnValue === null ? [] : [memberOnValue])].join('.');
}

function changedDeclarations(
  before: Declarations,
  after: Declarations,
  uses: readonly TypedUse[],
): readonly SurfaceFinding[] {
  const difference = (use: TypedUse): Difference | null => {
    const [old, now] = [before, after].map((side) => {
      const parts = side.find(use.specifier, use.mode, use.members);
      return use.memberOnValue === null ? parts : side.onInstance(parts, use.memberOnValue);
    });
    return compareParts(old ?? [], now ?? [], use.asType);
  };
  return groupBy(uses, wholeName).flatMap(([, group]) => {
    const [use] = group;
    const found = use === undefined ? null : difference(use);
    if (use === undefined || found === null) return [];
    const { specifier } = use;
    const name = titleOf(use);
    return [{ change: 'changed_declaration', specifier, name, ...found, uses: placesOf(group) }];
  });
}

/** The same finding for `import` and `require` becomes one. */
function merge(findings: readonly SurfaceFinding[]): readonly SurfaceFinding[] {
  const merged = new Map<string, SurfaceFinding>();
  for (const finding of findings) {
    const { change, specifier, name, before, after, uses } = finding;
    const key = JSON.stringify([change, specifier, name, before, after]);
    const known = merged.get(key);
    merged.set(key, { ...finding, uses: placesOf([...(known?.uses ?? []), ...uses]) });
  }
  return [...merged.values()];
}

/** Checks only what the user's code imports. Drift does a full comparison of the public API. */
export const compareSurface: CompareSurface = (input) => {
  const { uses, typeUses } = input.scan;
  const named = [...uses, ...typeUses].filter((use) => use.members.length > 0);
  const before = readDeclarations(input.before);
  const after = readDeclarations(input.after);
  const removed = removedExports(input, named, after);
  const gone = new Set(removed.map((one) => JSON.stringify([one.specifier, one.name])));
  const typed: readonly TypedUse[] = [
    ...uses.map((use) => ({ ...use, asType: false })),
    ...typeUses.map((use) => ({ ...use, asType: true })),
  ];
  const kept = typed.filter(
    (use) =>
      (use.members.length > 0 || use.mode === 'require') &&
      !(use.use === 'import' && use.members.length === 0) &&
      !gone.has(JSON.stringify([use.specifier, use.members[0] ?? ''])),
  );
  const entries = removedEntries(input, uses);
  return merge([...entries, ...removed, ...changedDeclarations(before, after, kept)]);
};
