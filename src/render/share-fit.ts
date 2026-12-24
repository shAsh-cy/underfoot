import type { CallSite, PackageResult, Reach } from '../core/result.ts';

/** Limits of the result schema, which a reader of the link applies. */
const MOST_TEXT = 1_024;
const MOST_STEPS = 100;
/** A link never holds more, so looking at more only costs time. */
const MOST_SITES = 1_000;

const RANK: Readonly<Record<Reach, number>> = { exact: 0, name: 1, none: 2, unresolved: 3 };

/** How much of the lists beside the call sites is kept. */
export interface Trim {
  /** Changed units that no kept call site reaches. */
  readonly changed: number;
  readonly others: number;
  readonly declaration: number;
}

export const TRIMS: readonly Trim[] = [
  { changed: Number.POSITIVE_INFINITY, others: Number.POSITIVE_INFINITY, declaration: MOST_TEXT },
  { changed: 40, others: 20, declaration: 200 },
  { changed: 5, others: 3, declaration: 80 },
];

const cut = (text: string, most: number): string =>
  text.length <= most ? text : `${text.slice(0, most - 3)}...`;

/** Every text of a value, cut to what the schema allows. */
export function withShortTexts<Value>(value: Value): Value {
  if (typeof value === 'string') return cut(value, MOST_TEXT) as Value;
  if (Array.isArray(value)) return value.map((one: unknown) => withShortTexts(one)) as Value;
  if (typeof value !== 'object' || value === null) return value;
  const entries = Object.entries(value).map(([name, inner]) => [name, withShortTexts(inner)]);
  return Object.fromEntries(entries) as Value;
}

/** Call sites from the strongest to the weakest. */
export function strongestFirst(sites: readonly CallSite[]): readonly CallSite[] {
  return sites.toSorted((one, other) => RANK[one.reach] - RANK[other.reach]).slice(0, MOST_SITES);
}

/** Changed units that the kept call sites need, a few others, and the call sites moved to fit. */
function trimChanged(result: PackageResult, kept: ReadonlySet<CallSite>, most: number) {
  const needed = new Set([...kept].map((site) => site.changed));
  let left = most;
  const places = new Map<number | null, number>();
  const changed = result.changed.filter((_, index) => {
    if (!needed.has(index) && left <= 0) return false;
    if (!needed.has(index)) left -= 1;
    places.set(index, places.size);
    return true;
  });
  const callSites = result.callSites
    .filter((site) => kept.has(site))
    .map((site) => ({
      ...site,
      changed: places.get(site.changed) ?? null,
      path: site.path.slice(-MOST_STEPS),
    }));
  return { changed, callSites };
}

/** The result with some of its call sites and with the other lists trimmed. */
export function trimmed(
  result: PackageResult,
  sites: readonly CallSite[],
  { changed, others, declaration }: Trim,
): PackageResult {
  const { surface, read } = result;
  const short = (text: string | null): string | null =>
    text === null ? null : cut(text, declaration);
  return {
    ...result,
    ...trimChanged(result, new Set(sites), changed),
    surface: surface.slice(0, others).map((one) => ({
      ...one,
      before: short(one.before),
      after: short(one.after),
      uses: one.uses.slice(0, others),
    })),
    dependencies: result.dependencies.slice(0, others),
    powers: result.powers.slice(0, others),
    read: {
      ...read,
      unreadable: read.unreadable.slice(0, others),
      unparsed: read.unparsed.slice(0, others),
      notFollowed: read.notFollowed.slice(0, others),
    },
  };
}
