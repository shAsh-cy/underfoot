/** The sentence for everything that can go wrong between a page, the engine and the registry. */
import { FORM, PROBLEM } from './copy.ts';
import { visible } from './views/node.ts';
import { EngineError } from './worker/client.ts';
import type { Pair, Problem, ProblemCode } from './worker/protocol.ts';

export type FieldName = 'package' | 'from' | 'to' | 'code';

/** One sentence at the form. */
export interface Notice {
  readonly text: string;
  /** The field that has to change, if there is one. */
  readonly field: FieldName | null;
}
export const notice = (text: string, field: FieldName | null = null): Notice => ({ text, field });

function unknownVersion({ name, from, to }: Pair, subject: string): Notice {
  const version = subject.slice(name.length + 1);
  const field: FieldName | null = version === to ? 'to' : version === from ? 'from' : null;
  return notice(PROBLEM.unknownVersion(visible(name), visible(version)), field);
}

type Tell = (subject: string, check: Pair) => Notice;

const TELL: Readonly<Record<ProblemCode, Tell>> = {
  unknown_package: (subject) => notice(PROBLEM.unknownPackage(visible(subject)), 'package'),
  bad_name: (subject) => notice(PROBLEM.badName(visible(subject)), 'package'),
  unknown_version: (subject, check) => unknownVersion(check, subject),
  offline: () => notice(PROBLEM.offline),
  registry: () => notice(PROBLEM.registry),
  over_limit: (subject) => notice(subject === 'compressed' ? PROBLEM.limits : PROBLEM.size),
  integrity: () => notice(PROBLEM.archive),
  archive: () => notice(PROBLEM.archive),
  cancelled: () => notice(FORM.cancelled),
  not_used: (subject) => notice(FORM.notUsed(visible(subject)), 'code'),
  code_not_parsed: () => notice(FORM.notParsed, 'code'),
  engine: () => notice(PROBLEM.engine),
};

export const problemIn = (error: unknown): Problem =>
  error instanceof EngineError ? error.problem : { code: 'engine', subject: '' };

/**
 * A request that fails while the browser has a network is a problem of the registry. Without a
 * network the engine itself cannot be loaded, and that is no reason to load the page again.
 */
export function noticeOf({ code, subject }: Problem, check: Pair, isOnline: boolean): Notice {
  if (code === 'offline' && isOnline) return TELL.registry(subject, check);
  return TELL[code === 'engine' && !isOnline ? 'offline' : code](subject, check);
}

/** A report often comes from a project with private packages, which the public registry hides. */
export function reportProblem(error: unknown, pair: Pair, isOnline: boolean): string {
  const problem = problemIn(error);
  const needsNetwork = problem.code === 'offline' || problem.code === 'engine';
  if (needsNetwork && !isOnline) return PROBLEM.offlineReport;
  if (problem.code === 'unknown_package') return PROBLEM.notPublic(visible(problem.subject));
  return noticeOf(problem, pair, true).text;
}
