/** Every string of the site. Voice: a calm site engineer, in short sentences. */
import { NAME, NPX_COMMAND } from '../src/product.ts';

const NUMBERS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'];

/** A count at the start of a sentence: words up to nine, digits above. */
export function countWord(count: number): string {
  return NUMBERS[count] ?? String(count);
}

const plural = (count: number, one: string, many: string): string => (count === 1 ? one : many);
const inside = (count: number): string => countWord(count).toLowerCase();

/**
 * What a sentence counts: calls of the reader, the same with an import line among them, the call
 * sites of a shortened link, or every export.
 */
export type Whose = 'yours' | 'sites' | 'link' | 'exports';

const OF: Readonly<Record<Whose, string>> = {
  yours: 'your',
  sites: 'your',
  link: 'the',
  exports: 'its',
};
const THINGS: Readonly<Record<Whose, readonly [one: string, many: string]>> = {
  yours: ['call', 'calls'],
  sites: ['call site', 'call sites'],
  link: ['call site', 'call sites'],
  exports: ['export', 'exports'],
};
const thing = (whose: Whose, count: number): string => plural(count, ...THINGS[whose]);
const tail = (whose: Whose): string => (whose === 'link' ? ' in this link' : '');

function hits(hit: number, total: number, whose: Whose): string {
  const all = `${thing(whose, total)}${tail(whose)}`;
  if (total === 1) return `${OF[whose] === 'your' ? 'Your' : 'The'} one ${all}`;
  if (hit < total) return `${countWord(hit)} of ${OF[whose]} ${inside(total)} ${all}`;
  return total === 2
    ? `Both of ${OF[whose]} ${all}`
    : `All ${inside(total)} of ${OF[whose]} ${all}`;
}

export const HOME = {
  title: ['See what', 'moved under', 'your code'],
  lead: `Pick a package and two versions. ${NAME} finds the functions that changed and shows the path from your calls down to them.`,
  examples: 'Real releases',
  key: {
    file: 'Your code',
    import: 'What you import',
    inside: 'Inside the package',
    base: 'Shared foundations',
    changed: 'What changed',
  },
  /** Takes the place of `key.file` when the reader gave no code. */
  keyExport: 'An export',
  keyLabel: 'What the colours mean',
  list: 'The same paths as a list',
  report: 'Open this as a report',
  nav: { skip: 'Skip to the content', sections: 'Sections of this page', pages: 'Pages' },
  noScript: 'Checking a package here needs JavaScript. The command line does the same without it:',
} as const;

export const FORM = {
  label: 'Check a package',
  package: 'Package',
  from: 'From',
  to: 'To',
  code: 'Your code',
  codeHint: 'A few lines that use the package. Leave it empty to look at every export.',
  submit: 'Check it',
  cancel: 'Stop',
  empty: 'Enter a package name and two versions.',
  typing: 'Press Check it when both versions are filled in.',
  ready: 'Press Check it to compare the two versions.',
  sameVersion: 'Both versions are the same. Pick two different ones.',
  cancelled: 'Stopped. Your code never left this page.',
  notUsed: (name: string): string =>
    `Your code does not call ${name}. Add a line that does, or empty the box to look at every export.`,
  notParsed: 'We could not parse your code. Look for a missing bracket or quote.',
} as const;

export const SCENE = {
  pullOne: 'Pull it out',
  pullMany: 'Pull them out',
  restore: 'Put it back',
  restoreMany: 'Put them back',
  gravity: 'Gravity',
  meaning: 'A fallen block can reach something that changed. That does not mean it is broken.',
  steps: (count: number): string => `${count} more ${plural(count, 'step', 'steps')}`,
  more: (count: number): string => `and ${count} more`,
  room: (drawn: number, total: number, whose: Whose): string =>
    `The picture has room for ${drawn} of ${total} ${thing(whose, total)}. The others are in the list.`,
} as const;

export const RUNNING = {
  fetching: 'Fetching both versions',
  reading: (functions: number): string =>
    `Reading ${functions} ${plural(functions, 'function', 'functions')}`,
  compared: (changed: number): string =>
    `${changed} ${plural(changed, 'function', 'functions')} changed`,
  walking: 'Walking up to your code',
} as const;

/** What changed, in the most exact word. `place` fits when several kinds changed. */
export type Noun = 'function' | 'value' | 'place';

/** How much of the change some calls stood on. */
export const STOOD = {
  it: 'it',
  all: 'them',
  some: (count: number): string => `${inside(count)} of them`,
  least: (count: number): string => `at least ${inside(count)} of them`,
} as const;

export const RESULT = {
  before: (changed: number, noun: Noun = 'function'): string =>
    `${countWord(changed)} ${plural(changed, noun, `${noun}s`)} changed.`,
  reaches: (hit: number, total: number, whose: Whose = 'yours', what: string = STOOD.it): string =>
    `${hits(hit, total, whose)} stood on ${what}.`,
  /** The calls that a step by name leads to. Without them the count before looks complete. */
  alsoMay: (count: number, changed: number): string =>
    `${countWord(count)} more may stand on ${plural(changed, 'it', 'one')}.`,
  mayReach: (count: number, whose: Whose = 'yours'): string =>
    `No certain path. ${countWord(count)} ${thing(whose, count)} may stand on it.`,
  /** Calls that run code whose own calls are not known. */
  openEnd: (count: number, whose: Whose = 'yours'): string =>
    `No certain path. ${countWord(count)} ${thing(whose, count)} ${plural(count, 'leads', 'lead')} to code we could not follow.`,
  noCaller: (changed: number): string =>
    `We found no path, but we do not know what calls ${plural(changed, 'the change', 'the changes')}.`,
  notRead: (files: number): string =>
    `We found no path, but we could not read ${plural(files, 'a file', `${files} files`)} of the package.`,
  noPath: (changed: number, whose: Whose = 'yours'): string =>
    `We found no path from ${whose === 'exports' ? 'an export' : 'your code'} to ${changed === 1 ? 'the change' : changed === 2 ? 'either change' : 'any of the changes'}.`,
  unchanged: 'The code you load is the same in both versions.',
  unchangedExports: 'The code behind its exports is the same in both versions.',
  brokenImport: 'You import a name that is gone in the new version.',
  minified: 'This package ships minified code, so we cannot follow it.',
  native: 'This package runs native code, which we cannot read.',
  wasm: 'This package runs WebAssembly, which we cannot read.',
  overLimit: 'This package is over a size limit, so we did not read it.',
  noEntry: 'We could not find the file that your import loads.',
  notParsed: 'We could not parse the main file of this package.',
  outOfTime: 'Reading this package took too long, so we stopped.',
  notAvailable: 'One of the two versions is not on the npm registry.',
  /** Always beside an answer without a path. The link leads to the measured misses. */
  noProof: 'No path found does not mean that none exists.',
  /** The same beside the answer that nothing changed. */
  noProofSame: 'We can miss a change.',
  missed: 'How often one is missed is measured',
  under:
    'We read the published files. We did not run them. Behaviour can still differ in ways this cannot see.',
  notCompared: 'The two versions were not compared, so this says nothing about your code.',
} as const;

/** The line under the sentence. Names between backticks are shown as code. */
export const DETAIL = {
  before: (names: string, where: string, many: boolean): string =>
    `${names} changed in ${where}. Pull ${many ? 'them' : 'it'} out and see what stood on ${many ? 'them' : 'it'}.`,
  reaches: (sites: string, units: string): string => `${sites} can reach ${units}.`,
  mayReach: (sites: string, units: string): string =>
    `${sites} may reach ${units}. One step matched only by the name of a method.`,
  /** The same without the reason, for an answer that says more than this. */
  alsoMay: (sites: string, units: string): string => `${sites} may reach ${units}.`,
  unresolved: (sites: string): string => `We could not match ${sites} to code in the package.`,
  openEnd: (sites: string, units: string, changed: string): string =>
    `${sites} may still reach ${changed}, because we could not follow the calls of ${units}.`,
  noCaller: (names: string, where: string): string =>
    `${names} changed in ${where}, and nothing that we could follow leads there. A path may still exist.`,
  notRead: (names: string, where: string): string =>
    `${names} changed in ${where}. What we could not read may lead there.`,
  stands: (sites: string): string => `We found no path from ${sites}.`,
  others: (count: number): string => `${inside(count)} others`,
  noPath: (names: string, where: string): string => `${names} changed in ${where}.`,
  unchanged: (functions: number, where: string): string =>
    `We compared ${functions} ${plural(functions, 'function', 'functions')} of ${where}.`,
  gone: (names: string, where: string): string => `${where} no longer exports ${names}.`,
  goneDefault: (where: string): string => `${where} no longer has a default export.`,
  file: (name: string): string => `The reason is in ${name}.`,
  notChecked: (where: string): string => `${where} was not checked.`,
} as const;

/** What keeps an answer from being the whole answer. */
export const LIMIT = {
  unreadable: (count: number): string =>
    `This check is incomplete: ${count} ${plural(count, 'function makes', 'functions make')} calls we could not follow.`,
  unparsed: (count: number): string =>
    `This check is incomplete: ${count} ${plural(count, 'file', 'files')} could not be parsed.`,
  dependency: (names: string, count: number): string =>
    `This check is incomplete: ${names} also changed and ${plural(count, 'was', 'were')} not compared.`,
} as const;

export const PATHS = {
  reaches: 'stands on',
  mayReach: 'may stand on',
  none: 'We found no path to a change.',
  openEnd: 'leads to code that we could not follow, so it may reach the change',
  same: 'This code is the same in both versions.',
  gone: (version: string): string => `uses an import that is gone in ${version}`,
  more: (count: number): string => `Show the other ${count}`,
  unresolved: 'We could not match this call to code in the package.',
  imports: (name: string): string => `import ${name}`,
  line: (file: string, line: number): string => `${file}:${line}`,
} as const;

export const PROBLEM = {
  unknownPackage: (name: string): string =>
    `npm has no package called "${name}". Check the spelling.`,
  unknownVersion: (name: string, version: string): string =>
    `npm has no version ${version} of ${name}.`,
  badName: (name: string): string => `"${name}" cannot be the name of an npm package.`,
  offline: 'You are offline. The three examples still work.',
  notPublic: (name: string): string =>
    `npm has no public package called "${name}", so we cannot check it here.`,
  offlineReport: 'You are offline, so we cannot fetch the package.',
  registry: 'The npm registry did not answer. Try again in a moment.',
  limits: 'This package is over the 30 MB limit, so we did not download it.',
  size: 'This package is over a size limit. We did not open it.',
  archive: 'The published archive is damaged or unsafe, so we did not open it.',
  engine: 'The checker stopped. Reload the page and try again.',
} as const;

export const REPORT = {
  title: (name: string, from: string, to: string): string => `${name} ${from} to ${to}`,
  name: 'Report',
  opening: 'Opening the report',
  sites: 'Call sites',
  exports: 'Exports',
  about: 'About this report',
  keys: 'Up and down move through the list. Enter opens a call site.',
  fromLink: 'This report came from a link.',
  linkPrivate: 'The link holds the whole report. It was not sent to any server.',
  again: 'Check it again here',
  checking: 'Checking again',
  same: 'Checked here. The published files show the same change. The paths are from the link.',
  different: 'Checked here. The published files do not show the change that this link claims.',
  shortened: (shown: number, total: number): string =>
    `Shortened to fit the link. It shows ${shown} of ${total} call sites.`,
  damaged: 'This link is damaged. Ask for a new one, or run the check here.',
  none: 'There is no report in this link. Run a check to make one.',
  crate: 'Damaged link',
  crateNote: 'we did not open it',
  gap: 'No report',
  gapNote: 'nothing in the link',
  noScript: 'The report is packed into the link, and only JavaScript can unpack it here.',
  run: 'Run a check',
  progress: (seen: number, total: number): string => `${seen} of ${total} looked at`,
  done: 'That is all of them.',
  way: 'The way down',
  code: {
    before: (where: string): string => `Before, ${where}`,
    after: (where: string): string => `After, ${where}`,
    same: (count: number): string => `${count} ${plural(count, 'line', 'lines')} the same`,
    loading: 'Fetching both versions to show the code',
    missing: 'This place is not in both versions, so there is nothing to put side by side.',
    names: (names: string): string => `The text is the same. ${names} now means something else.`,
    nothing: 'We found no path from this call to changed code.',
    openEnd:
      'We could not follow the calls of the last function on this way, so we cannot say where it ends.',
  },
} as const;

export const SECTIONS = {
  try: 'Try it',
  answer: 'A patch release changed this answer.',
  comment: 'On the pull request.',
  trust: 'How far it can be trusted.',
  install: 'Put it on your repository.',
} as const;

export const SHORT = {
  try: 'Try it',
  answer: 'The answer',
  comment: 'The comment',
  trust: 'The evidence',
  install: 'Set it up',
} as const;

export const COMMON = {
  copy: 'Copy',
  copied: 'Copied',
  selected: 'Selected',
  copyName: (what: string): string => `Copy ${what}`,
  missing: 'Nothing is standing here.',
  home: 'Back to the start',
  setBack: 'Set the 0 back',
  settled: 'It stands again. The page is still not here.',
  command: `${NPX_COMMAND} picomatch 4.0.6 4.0.7`,
  notMeasured: 'Not measured yet.',
  evidence: 'Evidence',
  source: 'Source code',
  security: 'Security model',
  licence: 'MIT licence',
  scroll: 'Scroll sideways to see every column.',
} as const;
