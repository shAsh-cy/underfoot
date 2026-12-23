/** Every string of the site. Voice: a calm site engineer, in short sentences. */
import { NAME, NPX_COMMAND } from '../src/product.ts';

const NUMBERS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'];

/** A count at the start of a sentence: words up to nine, digits above. */
export function countWord(count: number): string {
  return NUMBERS[count] ?? String(count);
}

const plural = (count: number, one: string, many: string): string => (count === 1 ? one : many);

export const HOME = {
  title: ['See what', 'moved under', 'your code'],
  lead: `Pick a package and two versions. ${NAME} finds the functions that changed and checks whether your calls stand on them.`,
  examples: 'Real releases',
  key: {
    file: 'Your code',
    import: 'What you import',
    inside: 'Inside the package',
    base: 'Shared foundations',
    changed: 'What changed',
  },
} as const;

export const FORM = {
  package: 'Package',
  from: 'From',
  to: 'To',
  code: 'Your code',
  codeHint: 'A few lines that use the package.',
  submit: 'Check it',
  cancel: 'Stop',
  empty: 'Enter a package name and two versions.',
  typing: 'Press Check it when both versions are filled in.',
  sameVersion: 'Both versions are the same. Pick two different ones.',
  cancelled: 'Stopped. Nothing was sent anywhere.',
} as const;

export const SCENE = {
  pullOne: 'Pull it out',
  pullMany: 'Pull them out',
  restore: 'Put it back',
  gravity: 'Gravity',
  meaning:
    'A fallen block means your code runs something that changed. It does not mean it is broken.',
  steps: (count: number): string => `${count} more ${plural(count, 'step', 'steps')}`,
  more: (count: number): string => `and ${count} more`,
} as const;

export const RUNNING = {
  fetching: 'Fetching both versions',
  reading: (functions: number): string =>
    `Reading ${functions} ${plural(functions, 'function', 'functions')}`,
  compared: (changed: number): string =>
    `${changed} ${plural(changed, 'function', 'functions')} changed`,
  walking: 'Walking up to your code',
} as const;

export const RESULT = {
  before: (changed: number): string =>
    `${countWord(changed)} ${plural(changed, 'function', 'functions')} changed.`,
  reaches: (hit: number, total: number): string =>
    total === 1
      ? 'Your one call stood on it.'
      : `${countWord(hit)} of your ${countWord(total).toLowerCase()} calls stood on it.`,
  mayReach: (count: number): string =>
    `No certain path. ${countWord(count)} ${plural(count, 'call', 'calls')} may stand on it.`,
  noPath: (changed: number): string =>
    `Nothing of yours moved. We found no path to ${changed === 1 ? 'the change' : changed === 2 ? 'either change' : 'any of the changes'}.`,
  unchanged: 'The code you load is the same in both versions.',
  brokenImport: 'You import a name that is gone in the new version.',
  minified: 'This package ships minified code, so we cannot follow it.',
  native: 'This package runs native code, which we cannot read.',
  wasm: 'This package runs WebAssembly, which we cannot read.',
  noEntry: 'We could not find the file that your import loads.',
  notParsed: 'We could not parse the main file of this package.',
  outOfTime: 'Reading this package took too long, so we stopped.',
  notAvailable: 'One of the two versions is not on the npm registry.',
  under:
    'We read the published files. We did not run them. Behaviour can still differ in ways this cannot see.',
} as const;

export const PROBLEM = {
  unknownPackage: (name: string): string =>
    `npm has no package called "${name}". Check the spelling.`,
  unknownVersion: (name: string, version: string): string =>
    `npm has no version ${version} of ${name}.`,
  offline: 'You are offline. The three examples still work.',
  registry: 'The npm registry did not answer. Try again in a moment.',
  limits: 'This package is over the 30 MB limit for the browser. Use the command line instead.',
  archive: 'The published archive is damaged or unsafe, so we did not open it.',
} as const;

export const REPORT = {
  fromLink: 'This report came from a link.',
  again: 'Check it again here',
  shortened: (shown: number, total: number): string =>
    `Shortened to fit the link. It shows ${shown} of ${total} call sites.`,
  damaged: 'This link is damaged. Ask for a new one, or run the check here.',
  none: 'There is no report in this link. Run a check to make one.',
  progress: (seen: number, total: number): string => `${seen} of ${total} looked at`,
  done: 'That is all of them.',
} as const;

export const SECTIONS = {
  try: 'Try it',
  answer: 'A patch release changed this answer.',
  comment: 'On the pull request.',
  trust: 'How far it can be trusted.',
  install: 'Put it on your repository.',
} as const;

export const COMMON = {
  copy: 'Copy',
  copied: 'Copied',
  missing: 'Nothing is standing here.',
  home: 'Back to the start',
  command: `${NPX_COMMAND} picomatch 4.0.6 4.0.7`,
} as const;
