import type { ChangedUnit, ChangeKind, PackageResult, Place } from '../core/result.ts';
import { code, counted, listed, type Phrase, plural } from './phrase.ts';

/** `jws` in `jws@4.0.1`. */
export const packageOf = (versioned: string): string => versioned.replace(/(?<=.)@[^@]*$/, '');

/** `parse` for `parse()`. */
export const bareLabel = (label: string): string => label.replace(/\(\)$/, '');

export const placeText = ({ file, line }: Place): string => `${file}:${line}`;

const NOUNS = { function: 'function', binding: 'value', load: 'place' } as const;

/** `2 functions`, `the function`: what changed, in the most exact word that fits all. */
export function changedThings(units: readonly ChangedUnit[]): string {
  const kinds = new Set(units.map((unit) => unit.kind));
  const [only] = kinds;
  const noun = kinds.size === 1 && only !== undefined ? NOUNS[only] : 'place';
  return units.length === 1 ? `the ${noun}` : `the ${counted(units.length, noun)}`;
}

const RESOLUTION: ReadonlyMap<ChangeKind, string> = new Map<ChangeKind, string>([
  ['now_resolves', 'now defined'],
  ['no_longer_resolves', 'no longer defined'],
  ['resolves_elsewhere', 'now defined in another place'],
]);

/** Same code around a name that means something else now. */
function resolutionOf(unit: ChangedUnit): Phrase {
  const names = unit.names.map((name) => [code(name)]);
  const what = RESOLUTION.get(unit.changes[0] ?? 'body') ?? 'different';
  const verb = plural(names.length, 'is', 'are');
  const where = unit.kind === 'load' ? 'code that runs on import' : code(bareLabel(unit.label));
  if (names.length === 0) return [where, ' uses a name that is ', what];
  return [where, ' uses ', ...listed(names), `, which ${verb} ${what}`];
}

function unitPhrase(unit: ChangedUnit): Phrase {
  if (!unit.changes.includes('body')) return resolutionOf(unit);
  if (unit.kind === 'load') return ['code that runs on import'];
  const word = unit.kind === 'function' ? 'body of ' : 'value of ';
  return [word, code(bareLabel(unit.label))];
}

/** What changed in a unit and where: `body of parse, lib/parse.js:1181`. */
export function changePhrase(result: PackageResult, unit: ChangedUnit): Phrase {
  const owner = packageOf(unit.package);
  const inside: Phrase = owner === result.package ? [] : [' in ', code(owner)];
  return [...unitPhrase(unit), ...inside, ', ', code(placeText(unit.after))];
}
