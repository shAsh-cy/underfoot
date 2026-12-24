/** The longer texts: what was measured, what the tool cannot see, and the page descriptions. */
import { NAME, SLUG } from '../src/product.ts';

const plural = (count: number, one: string, many: string): string => (count === 1 ? one : many);
const number = (value: number): string => value.toLocaleString('en-US');
/** Cut and not rounded, so that 99.96 is never shown as 100. */
const percent = (share: number): string => `${(Math.floor(share * 1000) / 10).toFixed(1)} percent`;

/** One sentence for each measurement. Every number comes from `bench/results`. */
export const TRUST = {
  lead: 'We check the tool in four ways, and we publish every case it gets wrong.',
  planted: 'Known by construction',
  plantedText: (correct: number, total: number): string =>
    `We built ${number(total)} pairs of small packages with one known change each. The answer was right for ${number(correct)} of them.`,
  reality: 'Against code that ran',
  realityText: (hit: number, executed: number, packages: number): string =>
    `We ran the documented examples of ${packages} real packages and recorded which functions ran. The graph reaches ${number(hit)} of ${number(executed)}, or ${percent(executed === 0 ? 0 : hit / executed)}.`,
  releases: 'Real releases',
  releasesText: (correct: number, total: number, releases: number): string =>
    `We wrote down the expected result for ${total} cases from ${releases} published releases before running the tool on them. ${correct} of ${total} came out as expected.`,
  yields: 'How often it can say no',
  yieldsText: (quiet: number, exports: number, pairs: number): string =>
    `For ${number(exports)} exports in ${number(pairs)} pairs of neighbouring releases, ${percent(quiet)} came out unchanged or without a path that we could find. Use it to see the path to a change, not to decide what to skip.`,
  allRight: 'We found no miss.',
  wrong: (count: number): string =>
    `${number(count)}\u00a0${plural(count, 'wrong answer is', 'wrong answers are')} listed on the evidence page.`,
  misses: (count: number): string =>
    `${number(count)}\u00a0${plural(count, 'miss is', 'misses are')} listed on the evidence page.`,
  blind: 'What it cannot see',
  blindText: [
    'Minified code. We say so and stop.',
    'Native code and WebAssembly.',
    'Access by a computed name, such as `table[key]()`.',
    'Values that you pass out of the file. We follow them only part of the way.',
    'Behaviour that depends on data. A path shows that a call can get there, not that it does.',
  ],
  link: 'Read all the evidence',
} as const;

export const ANSWER = {
  lead: (name: string, to: string, unit: string): string =>
    `${name} ${to} is a patch release. One condition inside ${unit} is different, and the same call returns something else.`,
  returned: (version: string): string => `${version} returns`,
  run: { label: 'Run the call yourself, with either version', copy: 'the command for the call' },
  why: { label: `Ask ${NAME} what changed`, copy: `the ${NAME} command` },
} as const;

export const COMMENT = {
  lead: 'When a pull request moves a lockfile, one comment says which of your calls reach code that changed, by which path, and in which line. The next push updates the same comment.',
  frame: 'The comment as it is written',
  note: 'This is the output for the first example on this page, made by the same code.',
} as const;

export const INSTALL = {
  lead: 'Add one file. It runs when a pull request changes a lockfile or a package.json. It reads the published packages and never runs them.',
  file: `.github/workflows/${SLUG}.yml`,
  copyName: 'the workflow file',
  pinned:
    'There is no tagged release yet. The long hash is the commit that this page was built from.',
  placeholder:
    'This copy of the page was not built by GitHub, so the long hash in the last line is a placeholder.',
  wall: `${SLUG}.yml`,
} as const;

export const EVIDENCE = {
  title: 'Evidence',
  lead: 'Every number here comes from a file in the repository. Every case that went wrong is listed.',
  contents: 'On this page',
  stamp: (date: string, node: string, machine: string): string =>
    `Measured on ${date} with Node ${node} on ${machine}.`,
  reproduce: 'Reproduce it',
  file: 'Results file',
  noMisses: 'Nothing went wrong in this measurement.',
  known: {
    title: 'Known failures',
    text: 'These cases come out wrong today, and we know why. A check fails when another case joins them, and also when one of them starts to come out right, so the list stays true.',
    none: 'No case is known to come out wrong.',
    table: 'Every known failure, grouped by cause',
    measurements: {
      t1: 'Known by construction',
      t3: 'Real releases',
      parity: 'Same answer everywhere',
    },
  },
  planted: {
    title: 'Known by construction',
    text: 'A generator writes small packages in two versions with one known change. The right answer follows from the way each pair was built, so nobody had to judge it.',
    byChange: 'By kind of change',
    byShape: 'By shape of the package',
    failures: 'Pairs with a wrong answer',
    columns:
      'Missed counts the paths and changes that an answer left out. Invented counts those that it named and that are not there. Precision and recall come from these two. An answer can also be wrong without them: it finds the right path, but is too certain of it or not certain enough.',
  },
  reality: {
    title: 'Against code that ran',
    text: 'Real packages ran in a closed box while the engine recorded which functions were entered. A function that ran and that the graph does not reach is a miss.',
    recall: 'Recall is the share of functions that ran and that the graph reaches.',
    tightness:
      'Tightness is the share of reached functions that ran. It shows noise. It is not precision, because other arguments run other functions.',
    byCalls: (hit: number, executed: number, recall: number): string =>
      `Counting only what ran because the script called something, the graph reaches ${number(hit)} of ${number(executed)}, or ${percent(recall)}.`,
    packages: 'Packages',
    misses: (count: number): string => `Every miss, ${number(count)} in all`,
  },
  releases: {
    title: 'Real releases',
    text: 'The expected result was written down before the tool ran on the release. Where behaviour differs, both outputs were recorded by running the two versions.',
    cases: 'Every case',
  },
  yields: {
    title: 'How often it can say no',
    text: 'Each export of a release counts as if it were the only one in use. The second graph joins functions by name alone. It is wrong in both directions and is only here to compare.',
    summary: 'All exports together',
    pairs: (count: number): string => `The ${number(count)} release pairs that were compared`,
    failed: 'Pairs that could not be compared',
    /** Empty when nothing may reach a change. The two reasons are only there when they occur. */
    cold: (count: number, total: number): string => {
      if (total === 0) return '';
      const exports = `${number(total)} ${plural(total, 'export', 'exports')} may reach a change.`;
      const byName = 'there is a path in which one step matched only by name.';
      if (count === 0) return `${exports} For each of them ${byName}`;
      const others = total > count ? ` For the other ${number(total - count)} ${byName}` : '';
      return `${exports} For ${number(count)} of them we found no path. We still say "may", because we could not follow some code on the way, or because we do not know what calls the change.${others}`;
    },
    count: (measured: number, wanted: number): string =>
      measured >= wanted
        ? `All ${number(wanted)} pairs of the list were measured.`
        : `${number(measured)} of the ${number(wanted)} pairs of the list fitted into the time of this run. They are spread evenly over the list.`,
  },
} as const;

/** Column heads. */
export const COLUMNS = {
  change: 'Change',
  shape: 'Shape',
  cases: 'Cases',
  correct: 'Right',
  wrong: 'Wrong',
  missed: 'Missed',
  invented: 'Invented',
  precision: 'Precision',
  recall: 'Recall',
  total: 'Total',
  id: 'Case',
  measurement: 'Measurement',
  why: 'What went wrong',
  package: 'Package',
  versions: 'Versions',
  executed: 'Ran',
  hit: 'Ran and reached',
  reached: 'Reached',
  unit: 'Function',
  cause: 'Cause',
  detail: 'Detail',
  expected: 'Expected',
  actual: 'Result',
  right: 'Right',
  behaviour: 'Old and new output',
  note: 'Note',
  exports: 'Exports',
  graph: 'Graph',
  ours: NAME,
  names: 'By name only',
  quiet: 'No path found or unchanged',
  yes: 'yes',
  no: 'no',
} as const;

export const KIND = {
  broken_import: 'Import gone',
  reaches: 'Reaches',
  may_reach: 'May reach',
  no_path: 'No path found',
  unchanged: 'Unchanged',
  cannot_read: 'Cannot read',
} as const;

/** Titles and descriptions for search engines and link previews. */
export const META = {
  home: {
    title: `${NAME}: see what moved under your code`,
    description:
      'Shows which functions of an npm package changed between two versions, and the path from your calls down to them.',
    image: 'Blocks named after functions. One was pulled out, and the files above it are falling.',
  },
  report: {
    title: `Report | ${NAME}`,
    description: 'Which of your calls stand on code that changed in an upgrade, with every path.',
    image: 'Blocks named after functions and files, standing on each other.',
  },
  evidence: {
    title: `Evidence | ${NAME}`,
    description:
      'Every measurement of the tool, with every case it got wrong and how to run it again.',
    image: 'A wall of blocks with one gap. The missing block lies beside it.',
  },
  missing: {
    title: `Nothing is standing here | ${NAME}`,
    description: 'This page does not exist.',
    image: 'Blocks named after functions and files, standing on each other.',
  },
} as const;

/** What two of the preview images say. The third one shows the headline of the start page. */
export const PREVIEW = {
  report: 'Which of your calls stand on what changed',
  evidence: 'Every number, and every miss',
} as const;
