import { parseArgs } from 'node:util';
import type { DependencyPin } from './acquire/contract.ts';
import { FAIL_ON, type FailOn } from './cli-report.ts';
import { Stop } from './cli-stop.ts';
import { NAME, NPX_COMMAND, REPOSITORY_URL } from './product.ts';

interface Shared {
  readonly json: boolean;
  readonly failOn: FailOn;
}

export type Command =
  | { readonly run: 'help' }
  | { readonly run: 'version' }
  | (Shared & {
      readonly run: 'compare';
      readonly name: string;
      readonly from: string;
      readonly to: string;
      /** Null when no dependency is pinned. */
      readonly pins: readonly DependencyPin[] | null;
      /** Folder with the code that uses the package. */
      readonly folder: string | null;
    })
  | (Shared & { readonly run: 'since'; readonly branch: string; readonly folder: string });

export const HELP = `${NAME} shows which code changed between two versions of an npm package,
and the paths from your code to it. It never runs the package.

  ${NPX_COMMAND} picomatch 4.0.6 4.0.7
      Compare two versions and list what changed.

  ${NPX_COMMAND} picomatch 4.0.6 4.0.7 --in .
      Also follow the calls from the code in this folder.

  ${NPX_COMMAND} --since main
      Check every package that changed in a lockfile since this branch.

Options
  --in <folder>             Folder with your code. With --since, the root of the repository.
                            Its lockfile gives the versions of dependencies, unless you use --dep.
  --since <branch>          Compare the lockfiles with this branch.
  --dep <name@from..to>     Versions of a dependency to compare too. Can be repeated.
  --json                    Print the result as JSON.
  --fail-on <what>          End with code 1 on broken_import or reaches. Default: never.
  --help                    Show this text.
  --version                 Show the version.

Exit codes
  0  Done. Read the text too: a package or a lockfile that cannot be read also ends with 0.
  1  --fail-on matched.
  2  The command was not understood.
  3  The check could not finish, or not for every package. A second run may help.

${REPOSITORY_URL}
`;

const OPTIONS = {
  in: { type: 'string' },
  since: { type: 'string' },
  dep: { type: 'string', multiple: true },
  json: { type: 'boolean' },
  'fail-on': { type: 'string' },
  help: { type: 'boolean', short: 'h' },
  version: { type: 'boolean', short: 'v' },
} as const;

const wrong = (sentence: string): Stop => new Stop('usage', sentence);

function parse(args: readonly string[]) {
  try {
    return parseArgs({ args: [...args], options: OPTIONS, allowPositionals: true });
  } catch (error) {
    const code = (error as { readonly code?: string }).code;
    const option = /'(-[^' ]+)/.exec(error instanceof Error ? error.message : '')?.[1] ?? '';
    throw wrong(
      code === 'ERR_PARSE_ARGS_UNKNOWN_OPTION'
        ? `There is no option ${option}.`
        : `The option ${option} has a wrong value.`,
    );
  }
}

function readFailOn(value: string | undefined): FailOn {
  const known = FAIL_ON.find((one) => one === (value ?? 'never'));
  if (known === undefined) throw wrong(`--fail-on takes ${FAIL_ON.join(', ')}.`);
  return known;
}

function readPin(text: string): DependencyPin {
  const [, name, from, to] = /^(@?[^@]+)@([^@]+?)\.\.([^@]+)$/.exec(text) ?? [];
  if (name === undefined || from === undefined || to === undefined) {
    throw wrong(`--dep takes name@from..to, for example jws@3.2.2..4.0.1, and not ${text}.`);
  }
  return { name, from, to, fromIntegrity: null, toIntegrity: null };
}

type Values = ReturnType<typeof parse>['values'];

function readSince(branch: string, positionals: readonly string[], values: Values): Command {
  if (positionals.length > 0 || values.dep !== undefined) {
    throw wrong('--since checks the lockfile, so it takes no package and no --dep.');
  }
  const folder = values.in ?? '.';
  return { run: 'since', branch, folder, ...readShared(values) };
}

const readShared = (values: Values): Shared => ({
  json: values.json === true,
  failOn: readFailOn(values['fail-on']),
});

function readCompare(positionals: readonly string[], values: Values): Command {
  const [name, from, to, ...rest] = positionals;
  if (name === undefined) throw wrong('Which package? Give a name and two versions, or --since.');
  if (from === undefined || to === undefined || rest.length > 0) {
    throw wrong('Give a package name and two versions, for example picomatch 4.0.6 4.0.7.');
  }
  const pins = values.dep?.map(readPin) ?? null;
  const folder = values.in ?? null;
  return { run: 'compare', name, from, to, pins, folder, ...readShared(values) };
}

export function readCommand(args: readonly string[]): Command {
  const { values, positionals } = parse(args);
  if (values.help === true) return { run: 'help' };
  if (values.version === true) return { run: 'version' };
  return values.since === undefined
    ? readCompare(positionals, values)
    : readSince(values.since, positionals, values);
}
