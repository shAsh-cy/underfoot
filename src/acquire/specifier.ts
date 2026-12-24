import type { PackageIndex } from './contract.ts';
import { isPackageName } from './names.ts';
import { maxSatisfying } from './range.ts';

/** What the value of a dependency asks the registry for. */
export interface Wanted {
  readonly name: string;
  readonly range: string;
}

/** `npm:other@^1.0.0` installs another package under this name. */
function readAlias(text: string): Wanted | null {
  const at = text.lastIndexOf('@');
  const wanted =
    at > 0 ? { name: text.slice(0, at), range: text.slice(at + 1) } : { name: text, range: '*' };
  return isPackageName(wanted.name) ? wanted : null;
}

/**
 * Reads the value of one dependency. Null when it does not come from the registry: a path, an
 * address, a git repository, a workspace, or an alias of something that is no package name.
 */
export function readSpecifier(name: string, value: string): Wanted | null {
  const text = value.trim();
  if (text.startsWith('npm:')) return readAlias(text.slice(4));
  return /[:/]/.test(text) ? null : { name, range: text };
}

/** Whether an installation could keep this version for the value of a dependency. */
export function accepts(name: string, value: string | null, version: string): boolean {
  const wanted = value === null ? null : readSpecifier(name, value);
  return wanted?.name === name && maxSatisfying([version], wanted.range) !== null;
}

/**
 * The version that an installation would pick today. Installers prefer the version behind the
 * `latest` tag when the range allows it, even when a higher one is published.
 */
export function pickVersion(index: PackageIndex, range: string): string | null {
  const { latest, versions } = index;
  const tagged = latest !== null && versions.has(latest) ? latest : null;
  if (range === 'latest') return tagged;
  if (tagged !== null && maxSatisfying([tagged], range) !== null) return tagged;
  return maxSatisfying(versions.keys(), range);
}
