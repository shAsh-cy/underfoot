import type {
  DependencyChange,
  PackageResult,
  Place,
  Power,
  PowerFinding,
  SurfaceFinding,
} from '../core/result.ts';
import { placeText } from './changes.ts';
import { code, counted, listed, named, type Phrase, plural, prose } from './phrase.ts';

/** Most lines of one kind for one package. */
const MOST_LINES = 5;
/** Text that is kept around the part of a declaration that differs. */
const AROUND = 24;
/** Longest part of a declaration in one line. */
const MOST_IN_DECLARATION = 90;

function usedAt(uses: readonly Place[]): Phrase {
  return listed(uses.map((place) => [code(placeText(place))]));
}

function sharedStart(one: string, other: string): number {
  let index = 0;
  while (index < Math.min(one.length, other.length) && one[index] === other[index]) index += 1;
  return index;
}

const reversed = (text: string): string => [...text].reverse().join('');

/** The part of each text that differs, with a few whole words around it. */
export function differing(before: string, after: string): readonly [string, string] {
  const start = sharedStart(before, after);
  const [oldRest, newRest] = [before.slice(start), after.slice(start)];
  const end = sharedStart(reversed(oldRest), reversed(newRest));
  const from = start <= AROUND ? 0 : start - AROUND;
  const cut = (text: string): string => {
    const to = end <= AROUND ? text.length : text.length - end + AROUND;
    const inner = text.slice(from, Math.min(to, from + MOST_IN_DECLARATION));
    const head = from === 0 ? inner : `...${inner.replace(/^\w{1,20}\W+/, '')}`;
    return from + inner.length < text.length ? `${head.replace(/\W+\w{1,20}$/, '')}...` : head;
  };
  return [cut(before), cut(after)];
}

function surfaceLine({ change, specifier, name, before, after, uses }: SurfaceFinding): Phrase {
  if (change === 'removed_export' && before !== null) {
    const where: Phrase = uses.length === 0 ? [] : [' You import it at ', ...usedAt(uses), '.'];
    return ['The new version has no file for ', code(specifier), '.', ...where];
  }
  if (change === 'removed_export') {
    const what: Phrase = name === 'default' ? ['has a default export'] : ['exports ', code(name)];
    const where: Phrase = uses.length === 0 ? [] : [' You import it at ', ...usedAt(uses), '.'];
    return [code(specifier), ' no longer ', ...what, '.', ...where];
  }
  const where: Phrase = uses.length === 0 ? [] : [' You use it at ', ...usedAt(uses), '.'];
  if (before === null || after === null) {
    return ['The type of ', code(name), ' changed.', ...where];
  }
  const [old, now] = differing(before, after);
  return [
    'The type of ',
    code(name),
    ' changed from ',
    code(old),
    ' to ',
    code(now),
    '.',
    ...where,
  ];
}

/** Any range or version, or a word for its absence. */
const orNone = (text: string | null): Phrase => (text === null ? ['none'] : [code(text)]);

/** ` moved from 3.2.2 to 4.0.1 (range ^3.2.2 to ^4.0.1)`. */
function movePhrase(change: DependencyChange): Phrase {
  const { fromRange, toRange, fromVersion, toVersion } = change;
  const ranges: Phrase = [...orNone(fromRange), ' to ', ...orNone(toRange)];
  if (fromVersion === toVersion) return [' has a new range, ', ...ranges];
  const versions: Phrase = [' moved from ', ...orNone(fromVersion), ' to ', ...orNone(toVersion)];
  return fromRange === toRange ? versions : [...versions, ' (range ', ...ranges, ')'];
}

function dependencyLine(change: DependencyChange): Phrase {
  const { name, fromRange, toRange, followed, note } = change;
  if (toRange === null) return ['It no longer depends on ', code(name), '.'];
  const start: Phrase =
    fromRange === null
      ? ['It now depends on ', code(name), ' ', code(toRange)]
      : ['Its dependency ', code(name), ...movePhrase(change)];
  if (followed) return [...start, '. We compared its code too.'];
  const why: Phrase = note === null ? [] : [' ', prose(note.replace(/\.?$/, '.'))];
  return [...start, '. We did not compare its code.', ...why];
}

const POWERS: Readonly<Record<Power, string>> = {
  child_process: 'can start other programs',
  network: 'can open network connections',
  file_write: 'can write files',
  eval: 'can run text as code',
  environment: 'reads environment variables',
  native_addon: 'loads a native addon',
  install_script: 'runs a script when it is installed',
};

function powerLine({ power, package: owner, file, line, detail }: PowerFinding): Phrase {
  const place = code(placeText({ file, line }));
  return ['New in ', code(owner), ': it ', POWERS[power], '. See ', place, ': ', code(detail)];
}

function capped(lines: readonly Phrase[], noun: string): readonly Phrase[] {
  const rest = lines.length - MOST_LINES;
  if (rest <= 0) return lines;
  return [...lines.slice(0, MOST_LINES), [`${counted(rest, `more ${noun}`)} not shown.`]];
}

/** Names that the code imports and that are gone. */
export function goneLines({ surface }: PackageResult): readonly Phrase[] {
  const gone = surface.filter((one) => one.change === 'removed_export');
  return capped(gone.map(surfaceLine), 'missing name');
}

/** Facts beside the paths, one line each: types, dependencies, new powers. */
export function detailLines({ surface, dependencies, powers }: PackageResult): readonly Phrase[] {
  const typed = surface.filter((one) => one.change === 'changed_declaration');
  return [
    ...capped(typed.map(surfaceLine), 'changed type'),
    ...capped(dependencies.map(dependencyLine), 'dependency change'),
    ...capped(powers.map(powerLine), 'new power'),
  ];
}

/** `jsonwebtoken 9.0.2, with jws 3.2.2 to 3.2.3` when only a dependency moved. */
export function headingPhrase(result: PackageResult): readonly [name: Phrase, versions: Phrase] {
  const { from, to, dependencies } = result;
  const name = [named(result.package)];
  if (from !== to) return [name, [named(from), ' to ', named(to)]];
  const moved = dependencies.filter((one) => one.fromVersion !== one.toVersion);
  if (moved.length === 0) return [name, [named(from)]];
  const parts = moved.map((one): Phrase => {
    const versions = [one.fromVersion, one.toVersion].map((version) => named(version ?? 'none'));
    return [named(one.name), ' ', versions[0] ?? '', ' to ', versions[1] ?? ''];
  });
  return [name, [named(from), ', with ', ...listed(parts)]];
}

/** What was read and what was not, over all packages. */
export function closingPhrase(results: readonly PackageResult[]): Phrase {
  const sum = (count: (one: PackageResult) => number): number =>
    results.reduce((all, one) => all + count(one), 0);
  const files = sum(({ read }) => read.files);
  if (files === 0) return ['No file of the package was read.'];
  const functions = sum(({ read }) => read.functions);
  const versions = plural(results.length, 'version');
  const opened = `Read ${counted(files, 'file')} with ${counted(functions, 'function')}`;
  const closed = [...new Set(results.flatMap(({ read }) => read.notFollowed))];
  const names = listed(
    closed.map((name) => [named(name)]),
    8,
  );
  const rest: Phrase = closed.length === 0 ? [] : [' Not opened: ', ...names, '.'];
  return [`${opened} in the new ${versions}.`, ...rest];
}
