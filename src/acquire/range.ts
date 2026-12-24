/**
 * Version ranges as npm reads them, without the loose forms. The rules follow the `semver`
 * package, including its rule for pre-releases. A recorded table in the tests holds its answers.
 */
interface Version {
  readonly numbers: readonly [major: number, minor: number, patch: number];
  /** Pre-release identifiers. Empty for a release. */
  readonly pre: readonly string[];
}

type Operator = '<' | '<=' | '>' | '>=' | '=';
type Comparator = readonly [operator: Operator, version: Version];
/** All must hold. An empty list accepts every release. */
type Comparators = readonly Comparator[];

const MOST_VERSION_LENGTH = 256;
/** Real ranges have fewer than a hundred characters. */
const MOST_RANGE_LENGTH = 4096;

const NUMBER = '(?:0|[1-9][0-9]*)';
const PRE = `-(?:${NUMBER}|[0-9]*[A-Za-z-][0-9A-Za-z-]*)(?:\\.(?:${NUMBER}|[0-9]*[A-Za-z-][0-9A-Za-z-]*))*`;
const BUILD = '\\+[0-9A-Za-z-]+(?:\\.[0-9A-Za-z-]+)*';
const PART = `(${NUMBER}|[xX*])`;
const PARTIAL = `${PART}(?:\\.${PART}(?:\\.${PART}(${PRE})?)?)?`;

const VERSION = new RegExp(`^v?(${NUMBER})\\.(${NUMBER})\\.(${NUMBER})(${PRE})?(?:${BUILD})?$`);
const SIMPLE = new RegExp(`^(\\^|~>?|[<>]?=?)([v=]*)${PARTIAL}$`);
const HYPHEN = new RegExp(`^([v= ]*)${PARTIAL} - ([v= ]*)${PARTIAL}$`);
const BUILDS = new RegExp(BUILD, 'g');

const LOWEST = ['0'];
const NOTHING: Comparators = [['<', { numbers: [0, 0, 0], pre: LOWEST }]];

const isNumeric = (id: string): boolean => /^[0-9]+$/.test(id);

function toVersion(numbers: readonly number[], pre: readonly string[] = []): Version | null {
  const [major = 0, minor = 0, patch = 0] = numbers;
  if (!numbers.every(Number.isSafeInteger)) return null;
  return { numbers: [major, minor, patch], pre };
}

const identifiers = (pre: string | undefined): readonly string[] =>
  pre === undefined ? [] : pre.slice(1).split('.');

function parseVersion(text: string): Version | null {
  if (text.length > MOST_VERSION_LENGTH) return null;
  const match = VERSION.exec(text.trim());
  if (match === null) return null;
  return toVersion([Number(match[1]), Number(match[2]), Number(match[3])], identifiers(match[4]));
}

const order = (a: number | string, b: number | string): number => (a === b ? 0 : a < b ? -1 : 1);

function orderIdentifiers(a: string, b: string): number {
  if (isNumeric(a) && isNumeric(b)) return order(Number(a), Number(b));
  if (isNumeric(a) !== isNumeric(b)) return isNumeric(a) ? -1 : 1;
  return order(a, b);
}

function orderPre(a: readonly string[], b: readonly string[]): number {
  if (a.length === 0 || b.length === 0) return order(b.length, a.length);
  for (const [index, id] of a.entries()) {
    const other = b[index];
    if (other === undefined) return 1;
    const result = orderIdentifiers(id, other);
    if (result !== 0) return result;
  }
  return order(a.length, b.length);
}

function orderNumbers(a: Version, b: Version): number {
  return (
    order(a.numbers[0], b.numbers[0]) ||
    order(a.numbers[1], b.numbers[1]) ||
    order(a.numbers[2], b.numbers[2])
  );
}

const orderVersions = (a: Version, b: Version): number =>
  orderNumbers(a, b) || orderPre(a.pre, b.pre);

const isAny = (part: string | undefined): boolean => part === undefined || /^[xX*]$/.test(part);

/** A version with some parts left open, for example `1.2.x`. */
interface OpenVersion {
  readonly numbers: readonly number[];
  readonly pre: readonly string[];
}

function toPartial(parts: readonly (string | undefined)[], pre: string | undefined): OpenVersion {
  const open = parts.findIndex(isAny);
  const numbers = (open === -1 ? parts : parts.slice(0, open)).map(Number);
  return { numbers, pre: numbers.length === 3 ? identifiers(pre) : [] };
}

function comparator(operator: Operator, version: Version | null): Comparators | null {
  if (version === null) return null;
  // npm drops `>=0.0.0`, which matters for the pre-releases of 0.0.0.
  const open =
    operator === '>=' && version.pre.length === 0 && version.numbers.every((one) => one === 0);
  return open ? [] : [[operator, version]];
}

const both = (low: Comparators | null, high: Comparators | null): Comparators | null =>
  low === null || high === null ? null : [...low, ...high];

/** The first version after everything that starts with these numbers. */
function below(numbers: readonly number[]): Comparators | null {
  const next = numbers.map((one, index) => (index === numbers.length - 1 ? one + 1 : one));
  return comparator('<', toVersion(next, LOWEST));
}

const from = ({ numbers, pre }: OpenVersion): Comparators | null =>
  comparator('>=', toVersion(numbers, pre));

/** How many leading numbers must stay the same under a caret. */
function caretWidth(numbers: readonly number[]): number {
  if (numbers[0] !== 0) return 1;
  return numbers[1] === 0 && numbers.length === 3 ? 3 : Math.min(2, numbers.length);
}

function openComparators(operator: string, numbers: readonly number[]): Comparators | null {
  const start = from({ numbers, pre: [] });
  if (operator === '>') {
    const next = numbers.map((one, index) => (index === numbers.length - 1 ? one + 1 : one));
    return comparator('>=', toVersion(next));
  }
  if (operator === '<') return comparator('<', toVersion(numbers, LOWEST));
  if (operator === '<=') return below(numbers);
  return operator === '>=' ? start : both(start, below(numbers));
}

function comparatorsFor(operator: string, version: OpenVersion): Comparators | null {
  const { numbers, pre } = version;
  if (numbers.length === 0) return operator === '<' || operator === '>' ? NOTHING : [];
  if (operator === '^') return both(from(version), below(numbers.slice(0, caretWidth(numbers))));
  if (operator.startsWith('~')) return both(from(version), below(numbers.slice(0, 2)));
  if (numbers.length < 3) return openComparators(operator, numbers);
  return comparator((operator === '' ? '=' : operator) as Operator, toVersion(numbers, pre));
}

/** `1.x.3` means nothing, except behind a caret or a tilde, where npm drops the end. */
function hasGap(parts: readonly (string | undefined)[]): boolean {
  const open = parts.findIndex(isAny);
  return open !== -1 && parts.slice(open).some((part) => !isAny(part));
}

/** npm drops `=` in front of an open version, but not in front of a full one. */
const isPrefixed = (prefix: string, version: OpenVersion): boolean =>
  version.numbers.length === 3 && prefix !== '' && prefix !== 'v';

function parseSimple(text: string): Comparators | null {
  const match = SIMPLE.exec(text);
  if (match === null) return null;
  const [, operator = '', prefix = '', major, minor, patch, pre] = match;
  const parts = [major, minor, patch];
  const version = toPartial(parts, pre);
  const strict = !/^[~^]/.test(operator);
  if (strict && (hasGap(parts) || isPrefixed(prefix, version))) return null;
  return comparatorsFor(operator, version);
}

/** npm removes the first star from a word it does not understand, so `1.2.3*` is `1.2.3`. */
function parseWord(word: string): Comparators | null {
  if (word === '') return [];
  const known = parseSimple(word);
  if (known !== null || !word.includes('*')) return known;
  const rest = word.replace(/[<>]?=?\*/, '');
  return /^(?:[<>]?=?)v?[0-9]+\.[0-9]+\.[0-9]+(?:-|$)/.test(rest) ? parseSimple(rest) : null;
}

function parseHyphen(text: string): Comparators | null {
  const match = HYPHEN.exec(text);
  if (match === null) return null;
  const low = toPartial([match[2], match[3], match[4]], match[5]);
  const high = toPartial([match[7], match[8], match[9]], match[10]);
  if (isPrefixed(match[1] ?? '', low)) return null;
  if (high.pre.length === 0 && isPrefixed(match[6] ?? '', high)) return null;
  const start = low.numbers.length === 0 ? [] : from(low);
  if (high.numbers.length === 0) return start;
  const full = high.numbers.length === 3;
  const end = full ? comparator('<=', toVersion(high.numbers, high.pre)) : below(high.numbers);
  return both(start, end);
}

/** One alternative of a range. Null when any part of it is not valid. */
function parseAlternative(text: string): Comparators | null {
  const hyphen = parseHyphen(text);
  if (hyphen !== null) return hyphen;
  const joined = text.replace(/([<>]=?|=) (?=[v=]*[0-9xX*])/g, '$1').replace(/(~>?|\^) /g, '$1');
  let all: Comparators | null = [];
  for (const word of joined.split(' ')) all = both(all, parseWord(word));
  return all;
}

function parseRange(text: string): readonly Comparators[] | null {
  if (text.length > MOST_RANGE_LENGTH) return null;
  const alternatives: Comparators[] = [];
  for (const part of text.trim().replace(/\s+/g, ' ').split('||')) {
    const parsed = parseAlternative(part.trim().replace(BUILDS, ''));
    if (parsed === null) return null;
    alternatives.push(parsed);
  }
  // npm shortens a range with an open alternative to that one, which leaves out pre-releases.
  const open = alternatives.find((one) => one.length === 0);
  return open === undefined ? alternatives : [open];
}

function holds([operator, wanted]: Comparator, version: Version): boolean {
  const result = orderVersions(version, wanted);
  if (result === 0) return operator.includes('=');
  return operator.startsWith(result < 0 ? '<' : '>');
}

function accepts(comparators: Comparators, version: Version): boolean {
  if (!comparators.every((one) => holds(one, version))) return false;
  if (version.pre.length === 0) return true;
  // A pre-release only counts when the range names one with the same three numbers.
  return comparators.some(([, one]) => one.pre.length > 0 && orderNumbers(one, version) === 0);
}

/** The highest version that satisfies the range, or null. Text that is no version is skipped. */
export function maxSatisfying(versions: Iterable<string>, range: string): string | null {
  const alternatives = parseRange(range);
  if (alternatives === null) return null;
  let best: { readonly text: string; readonly version: Version } | null = null;
  for (const text of versions) {
    const version = parseVersion(text);
    if (version === null || !alternatives.some((one) => accepts(one, version))) continue;
    if (best === null || orderVersions(version, best.version) > 0) best = { text, version };
  }
  return best?.text ?? null;
}

/** Order by precedence, for sorting. Text that is no version comes first, by code unit. */
export function compareVersions(a: string, b: string): number {
  const [left, right] = [parseVersion(a), parseVersion(b)];
  if (left !== null && right !== null) return orderVersions(left, right);
  if (left === null && right === null) return order(a, b);
  return left === null ? -1 : 1;
}

/** Whether the text is a version exactly as the registry writes it, without `v` and spaces. */
export const isVersion = (text: string): boolean =>
  /^[0-9]\S*$/.test(text) && parseVersion(text) !== null;
