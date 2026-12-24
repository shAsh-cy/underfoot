/** Everything the worker can do, without the worker around it, so that it can be tested. */
import type {
  DependencyPin,
  FetchLike,
  LoadedPair,
  PairRequest,
  Registry,
} from '../../src/acquire/contract.ts';
import { AcquireError } from '../../src/acquire/error.ts';
import { loadPair } from '../../src/acquire/pair.ts';
import { createRegistry } from '../../src/acquire/registry.ts';
import { analyze } from '../../src/core/analyze.ts';
import { excerptOf } from '../../src/core/excerpt.ts';
import type { AnalyzeInput, Consumer, Excerpt, Progress } from '../../src/core/model.ts';
import { parseFile } from '../../src/core/parse.ts';
import type { ChangedUnit, PackageResult } from '../../src/core/result.ts';
import { LIMITS } from '../../src/product.ts';
import { decodeShare, encodeShare } from '../../src/render/share.ts';
import type { Check, Checked, Kind, Pair, Problem, Questions, Step } from './protocol.ts';

export interface ServiceParts {
  readonly fetch: FetchLike;
  /** Milliseconds on a steady clock. */
  readonly now: () => number;
}
export type OnStep = (step: Step) => void;
export type Service = {
  readonly [One in Kind]: (
    input: Questions[One]['input'],
    onStep: OnStep,
  ) => Promise<Questions[One]['answer']>;
};

/** Answers one question of the page. */
export const answerTo = <One extends Kind>(
  service: Service,
  kind: One,
  input: Questions[One]['input'],
  onStep: OnStep,
): Promise<Questions[One]['answer']> => service[kind](input, onStep);

class CheckError extends Error {
  readonly problem: Problem;

  constructor(problem: Problem) {
    super(problem.code);
    this.problem = problem;
  }
}

export function problemOf(error: unknown): Problem {
  if (error instanceof CheckError) return error.problem;
  if (error instanceof AcquireError) return { code: error.code, subject: error.subject };
  return { code: 'engine', subject: error instanceof Error ? error.message : '' };
}

/** The pasted code has no file name. TypeScript with JSX in it needs the second one. */
const FILE_NAMES = ['code.ts', 'code.tsx'] as const;

function consumerOf({ code }: Check): Consumer | null {
  if (code.trim() === '') return null;
  const path = FILE_NAMES.find((name) => parseFile(name, code).status === 'parsed');
  if (path === undefined) throw new CheckError({ code: 'code_not_parsed', subject: '' });
  return { kind: 'files', files: [{ path, text: code }], aliases: [] };
}

/** A package that offers nothing to `import` is looked at the way `require` loads it. */
function everyExport({ after }: LoadedPair): Consumer {
  const { type, module, exports } = after.manifest;
  const isImported = type === 'module' || module !== null || /"import"/.test(textOf(exports));
  return { kind: 'exports', mode: isImported ? 'import' : 'require' };
}

const textOf = (value: unknown): string => JSON.stringify(value) ?? '';

function stepOf(progress: Progress): Step {
  switch (progress.stage) {
    case 'read':
      return { stage: 'read', functions: progress.functions };
    case 'compared':
      return { stage: 'compared', changed: progress.changed };
    case 'walked':
      return { stage: 'walked' };
  }
}

/** Lets the message about a stage leave the worker before the next stage blocks it. */
const breathe = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

async function run(input: AnalyzeInput, now: () => number, onStep: OnStep): Promise<PackageResult> {
  const steps = analyze(input, { now, budgetMs: LIMITS.analysisMs });
  for (;;) {
    const step = steps.next();
    if (step.done === true) return step.value;
    onStep(stepOf(step.value));
    await breathe();
  }
}

const requestFor = (pair: Pair, pins: readonly DependencyPin[] | null): PairRequest => ({
  ...pair,
  fromIntegrity: null,
  toIntegrity: null,
  pins,
});

/** The dependencies that a result followed, so that their code can be shown too. */
const pinsOf = ({ dependencies }: PackageResult): readonly DependencyPin[] =>
  dependencies
    .filter((one) => one.followed)
    .map(({ name, fromVersion, toVersion }) => ({
      name,
      from: fromVersion,
      to: toVersion,
      fromIntegrity: null,
      toIntegrity: null,
    }));

function excerptIn(pair: LoadedPair, changed: ChangedUnit): Excerpt | null {
  const holder = [pair, ...pair.dependencies].find(
    ({ after }) => `${after.name}@${after.version}` === changed.package,
  );
  return holder === undefined ? null : excerptOf(holder.before, holder.after, changed);
}

/** A changed name can leave the text of a function as it was. Then only its place is checked. */
function isShown(pair: LoadedPair, changed: ChangedUnit): boolean {
  const excerpt = excerptIn(pair, changed);
  if (excerpt === null) return false;
  if (!changed.changes.includes('body')) return true;
  return [...excerpt.before, ...excerpt.after].some((line) => line.changed);
}

export function createService({ fetch, now }: ServiceParts): Service {
  const registry: Registry = createRegistry({ fetch, cache: null, limits: LIMITS });
  let kept: { readonly key: string; readonly pair: Promise<LoadedPair> } | null = null;

  /** Keeps the last pair, because a reader opens one call site after another. */
  const load = (result: PackageResult): Promise<LoadedPair> => {
    const { package: name, from, to } = result;
    const pins = pinsOf(result);
    const key = JSON.stringify([name, from, to, pins]);
    if (kept?.key === key) return kept.pair;
    const pair = loadPair(registry, requestFor({ name, from, to }, pins));
    kept = { key, pair };
    pair.catch(() => {
      if (kept?.pair === pair) kept = null;
    });
    return pair;
  };

  const check = async (input: Check, onStep: OnStep): Promise<Checked> => {
    const pasted = consumerOf(input);
    const { name, from, to } = input;
    const pair = await loadPair(registry, requestFor({ name, from, to }, null));
    onStep({ stage: 'fetched' });
    const consumer = pasted ?? everyExport(pair);
    const result = await run({ ...pair, consumer }, now, onStep);
    const isQuiet = result.kind === 'no_path' || result.kind === 'unchanged';
    if (isQuiet && result.callSites.length === 0 && pasted !== null) {
      throw new CheckError({ code: 'not_used', subject: name });
    }
    return { result, fragment: await encodeShare(result) };
  };

  return {
    check,
    versions: async (name) => {
      const { versions, latest } = await registry.index(name);
      return { versions: [...versions.keys()], latest };
    },
    again: async (result) => {
      const pair = await load(result);
      return result.changed.every((changed) => isShown(pair, changed));
    },
    excerpt: async ({ result, changed }) => excerptIn(await load(result), changed),
    open: decodeShare,
  };
}
