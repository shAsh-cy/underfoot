import { readFileSync } from 'node:fs';
import type { ImportMode, Use } from '../../src/core/model.ts';
import type { NpmManifest } from '../install.ts';

export interface RealityPackage {
  readonly name: string;
  readonly version: string;
  readonly integrity: string;
  /** File in `scripts` that uses the package as its documentation shows. */
  readonly script: string;
  /**
   * What the script uses, written by hand and taken only while the scan of user code is a stub.
   * `name` is an export, `a.b` a member of one, `=` the exported value itself and `.name` a
   * member of a value that came out of the package. Another entry point goes in front.
   */
  readonly uses: readonly string[];
}

const here = (file: string): URL => new URL(file, import.meta.url);

export const readPackages = (): readonly RealityPackage[] =>
  JSON.parse(readFileSync(here('./packages.json'), 'utf8')) as readonly RealityPackage[];

export const readScript = (one: RealityPackage): string =>
  readFileSync(here(`./scripts/${one.script}`), 'utf8');

export const modeOf = (one: RealityPackage): ImportMode =>
  one.script.endsWith('.cjs') ? 'require' : 'import';

export function manifestOf(packages: readonly RealityPackage[]): NpmManifest {
  return {
    name: 'reality-check',
    private: true,
    dependencies: Object.fromEntries(packages.map(({ name, version }) => [name, version])),
  };
}

function useFrom(written: string, one: RealityPackage): Use {
  const words = written.split(' ');
  const text = words.at(-1) ?? '';
  const onValue = text.startsWith('.');
  const members = onValue || text === '=' ? [] : text.split('.');
  return {
    file: one.script,
    line: 1,
    column: 0,
    name: written,
    use: onValue ? 'member' : 'call',
    specifier: words.length > 1 ? (words[0] ?? one.name) : one.name,
    mode: modeOf(one),
    members,
    memberOnValue: onValue ? text.slice(1) : null,
  };
}

export const handWrittenUses = (one: RealityPackage): readonly Use[] =>
  one.uses.map((written) => useFrom(written, one));

/** The first block of a script holds its imports and nothing else. */
export const importsOnly = (script: string): string => `${script.split('\n\n')[0]}\n`;
