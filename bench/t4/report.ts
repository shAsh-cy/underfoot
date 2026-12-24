import type { KindCounts, YieldResults } from '../contract.ts';

/** The number after an option, or no limit. */
export function numberAfter(args: readonly string[], option: string): number {
  const at = args.indexOf(option);
  const wanted = at === -1 ? Number.POSITIVE_INFINITY : Number(args[at + 1]);
  if (Number.isNaN(wanted) || wanted < 1) throw new Error(`${option} needs a number`);
  return wanted;
}

const listed = (counts: KindCounts): string =>
  Object.entries(counts)
    .filter(([, count]) => count > 0)
    .map(([kind, count]) => `${kind} ${count}`)
    .join(', ');

const percent = (part: number): string => `${(part * 100).toFixed(1)} percent`;

export function yieldSummary(results: YieldResults): string {
  const { exports, counts, baseline, quiet, baselineQuiet, failed } = results;
  return [
    `yield: ${exports} exports in ${results.pairs.length} of ${results.wanted} pairs`,
    `  engine    ${listed(counts)}; quiet ${percent(quiet)}`,
    `  baseline  ${listed(baseline)}; quiet ${percent(baselineQuiet)}`,
    `  may_reach only because the trail goes cold: ${results.cold} of ${counts.may_reach}`,
    `  failed    ${failed.length}`,
    ...failed.map((one) => `    ${one.package}: ${one.why}`),
    '',
  ].join('\n');
}
