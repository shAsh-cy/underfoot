/**
 * Runs the programs that the engine once answered wrongly. The change runs from the code of the
 * user in every one of them, so any answer without a path or a warning is a wrong one.
 */
import type { AnalyzeOptions, PackageFiles } from '../../../src/core/model.ts';
import type { CallSite, PackageResult } from '../../../src/core/result.ts';
import type { Comparison } from '../../compare.ts';
import { type Engine, resultOf } from '../../engine.ts';
import type { Outcome } from '../score.ts';
import { FOUND_CHAINS } from './chains.ts';
import { FOUND_CLASSES, NOT_EXACT } from './classes.ts';
import type { Found } from './found.ts';
import { FOUND_INSIDE } from './inside.ts';
import { FOUND_LOST } from './lost.ts';
import { FOUND_ORDER } from './order.ts';
import { FOUND_USER } from './user.ts';

const PACKAGE = 'sample';

function packOf(files: Found['files'], version: string): PackageFiles {
  return {
    name: PACKAGE,
    version,
    manifest: {
      name: PACKAGE,
      version,
      main: 'index.js',
      module: null,
      type: 'commonjs',
      exports: null,
      types: null,
      dependencies: {},
      scripts: {},
    },
    files: new Map(Object.entries(files)),
    assets: [],
    refused: [],
  };
}

const changedFiles = ({ files, after }: Found): Found['files'] =>
  after ??
  Object.fromEntries(
    Object.entries(files).map(([path, text]) => [path, text.replaceAll('OLD', 'NEW')]),
  );

export function resultOfFound(
  engine: Pick<Engine, 'analyze'>,
  found: Found,
  options: AnalyzeOptions,
): PackageResult {
  const input = {
    before: packOf(found.files, '1.0.0'),
    after: packOf(changedFiles(found), '1.0.1'),
    consumer: { kind: 'files', files: [{ path: 'app.js', text: found.user }], aliases: [] },
    dependencies: [],
    dependencyChanges: [],
  } as const;
  return resultOf(engine, input, options);
}

const reaches = ({ reach }: CallSite): boolean => reach === 'exact' || reach === 'name';

/** True when the line that runs the change tells it. A warning counts only where it is as good. */
export const tells = (site: CallSite, { isOpen }: Found): boolean =>
  reaches(site) || (isOpen === true && site.openEnds > 0);

function missedIn({ kind, callSites }: PackageResult, found: Found): string | null {
  const sites = callSites.filter(({ line }) => line === (found.line ?? line));
  const isBare = kind === 'no_path' || kind === 'unchanged';
  if (!isBare && sites.some((site) => tells(site, found))) return null;
  const where = found.line === undefined ? 'any call site' : `line ${found.line}`;
  return `expected a path from ${where}, got ${kind}`;
}

const tooSure = ({ callSites }: PackageResult): string | null =>
  callSites.some(({ reach }) => reach === 'exact')
    ? 'expected no exact path, because the change cannot run, got reaches'
    : null;

const GROUPS = [
  { change: 'found in user code', programs: FOUND_USER, verdict: missedIn, isMiss: true },
  { change: 'found in packages', programs: FOUND_INSIDE, verdict: missedIn, isMiss: true },
  { change: 'found in classes', programs: FOUND_CLASSES, verdict: missedIn, isMiss: true },
  { change: 'lost in user code', programs: FOUND_LOST, verdict: missedIn, isMiss: true },
  { change: 'lost in packages', programs: FOUND_CHAINS, verdict: missedIn, isMiss: true },
  { change: 'changes not seen', programs: FOUND_ORDER, verdict: missedIn, isMiss: true },
  { change: 'found too certain', programs: NOT_EXACT, verdict: tooSure, isMiss: false },
] as const;

const comparisonOf = (problem: string | null, isMiss: boolean): Comparison => ({
  problems: problem === null ? [] : [problem],
  namingOnly: false,
  found: isMiss && problem === null ? 1 : 0,
  missed: isMiss && problem !== null ? 1 : 0,
  invented: !isMiss && problem !== null ? 1 : 0,
});

export const foundOutcomes = (
  engine: Pick<Engine, 'analyze'>,
  options: AnalyzeOptions,
): readonly Outcome[] =>
  GROUPS.flatMap(({ change, programs, verdict, isMiss }) =>
    programs.map((found) => ({
      planted: { id: `${change}: ${found.title}`, change, shape: 'written by hand' },
      comparison: comparisonOf(verdict(resultOfFound(engine, found, options), found), isMiss),
    })),
  );
