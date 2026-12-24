import type { PairRequest } from '../../src/acquire/contract.ts';
import { AcquireError } from '../../src/acquire/error.ts';
import type { AnalyzeInput } from '../../src/core/model.ts';
import type { PackageResult } from '../../src/core/result.ts';
import { createServices, type Services } from '../../src/services.ts';
import { pack } from '../fixtures-pack.ts';
import { sample } from '../render/samples.ts';
import { diffLockfile, gitAt, readRepository } from './repository.ts';

export interface TestServices extends Services {
  /** What was written, in order. */
  readonly out: string[];
  readonly errors: string[];
  readonly loaded: PairRequest[];
  readonly analyzed: AnalyzeInput[];
}

/** Result for a package: one of the fixtures, by name of the package. */
const RESULTS: ReadonlyMap<string, string> = new Map([
  ['picomatch', 'reaches'],
  ['lru-cache', 'broken_import'],
  ['ms', 'unchanged'],
  ['immer', 'may_reach'],
]);

function analyze({ after, before }: AnalyzeInput): PackageResult {
  const name = RESULTS.get(after.name);
  if (name === undefined) throw new Error(`no result for ${after.name}`);
  return { ...sample(name), from: before.version, to: after.version };
}

/** The real services with everything behind the network and the other modules replaced. */
export function testServices(changes: Partial<Services> = {}): TestServices {
  const out: string[] = [];
  const errors: string[] = [];
  const loaded: PairRequest[] = [];
  const analyzed: AnalyzeInput[] = [];
  return {
    ...createServices({ cache: false }),
    diffLockfile,
    gitAt,
    readRepository,
    write: (text) => void out.push(text),
    warn: (text) => void errors.push(text),
    color: false,
    loadPair: async (request) => {
      loaded.push(request);
      const { name, from, to } = request;
      if (name === 'offline') throw new AcquireError('offline', name);
      if (name === 'large') throw new AcquireError('over_limit', name);
      const [before, after] = [from, to].map((version) => pack({}, { name, version }));
      if (before === undefined || after === undefined) throw new Error('no versions');
      return { before, after, dependencies: [], dependencyChanges: [] };
    },
    analyze: (input) => {
      analyzed.push(input);
      return analyze(input);
    },
    ...changes,
    out,
    errors,
    loaded,
    analyzed,
  };
}
