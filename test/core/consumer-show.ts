import { findUses } from '../../src/core/consumer.ts';
import type { PathAlias, Use, UseScan } from '../../src/core/model.ts';

/** One use in short: place, kind, text, then mode and members, then the property on a value. */
export function show(use: Use): string {
  const members = `${use.mode === 'import' ? 'i' : 'r'}[${use.members.join('.')}]`;
  const property = use.memberOnValue === null ? '' : ` > ${use.memberOnValue}`;
  return `${use.line}:${use.column} ${use.use} ${use.name} ${members}${property}`;
}

export function scan(
  files: Readonly<Record<string, string>>,
  aliases: readonly PathAlias[] = [],
  name = 'p',
): UseScan {
  const list = Object.entries(files).map(([path, text]) => ({ path, text }));
  return findUses({ kind: 'files', files: list, aliases }, name);
}

/** Uses in one file, without the import lines. */
export function usesIn(code: string, path = 'a.ts'): readonly string[] {
  return scan({ [path]: code })
    .uses.filter((use) => use.use !== 'import')
    .map(show);
}

/** Uses in several files as `file` and text, without the import lines. */
export function usesAcross(
  files: Readonly<Record<string, string>>,
  aliases: readonly PathAlias[] = [],
): readonly string[] {
  return scan(files, aliases)
    .uses.filter((use) => use.use !== 'import')
    .map((use) => `${use.file} ${show(use)}`);
}
