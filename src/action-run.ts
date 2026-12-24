import { type Posted, postComment } from './action-comment.ts';
import {
  type Environment,
  type PullRequest,
  readPullRequest,
  readSettings,
  type Settings,
} from './action-settings.ts';
import { type Finished, isFailure, lockfileChanges, reportOn } from './cli-report.ts';
import { Stop } from './cli-stop.ts';
import { type PackageResult, RESULT_VERSION, type Report } from './core/result.ts';
import { COMMENT_MARKER, NAME, REPORT_URL } from './product.ts';
import { renderComment } from './render/comment.ts';
import type { LinkFor } from './render/contract.ts';
import { logLine, markdownProse } from './render/escape.ts';
import { resultSentence } from './render/sentence.ts';
import { encodeShare } from './render/share.ts';
import type { Services } from './services.ts';

/** The merge commit that the runner checked out, and the base branch before it. */
const HEAD = 'HEAD';
const BASE = 'HEAD^1';

const NO_BASE =
  'The commit before this pull request is not here. Set fetch-depth: 2 in the checkout step.';

/** That event checks out the base branch, and its token can do more than this needs. */
const WRONG_EVENT = 'Run this on pull_request and not on pull_request_target.';

const EMPTY: Report = { version: RESULT_VERSION, results: [], skipped: [] };

/** Compares the lockfiles of the two sides. Null when none differs. */
async function check(services: Services, { root }: Settings): Promise<Finished | null> {
  const git = services.gitAt(root);
  const paths = await git.changedLockfiles(BASE, HEAD).catch(() => {
    throw new Stop('unfinished', NO_BASE);
  });
  const changes = await lockfileChanges(services, git, root, BASE, paths);
  if (!changes.any) return null;
  if (changes.requests.length === 0) {
    return { report: { ...EMPTY, skipped: changes.skipped }, finished: true };
  }
  const repository = await services.readRepository(root);
  return reportOn(services, repository, changes.requests, changes.skipped);
}

/** Links are made first, because packing a result is asynchronous and rendering is not. */
async function linksFor({ results }: Report): Promise<LinkFor> {
  const links = new Map<PackageResult, string>();
  for (const result of results) links.set(result, await encodeShare(result));
  return (result) => {
    const link = links.get(result) ?? '';
    return link === '' ? null : `${REPORT_URL}#${link}`;
  };
}

const POSTED: Readonly<Record<Posted, string>> = {
  created: 'Wrote a comment on the pull request.',
  updated: 'Updated the comment on the pull request.',
  same: 'The comment on the pull request already says this.',
  none: 'Nothing to say on the pull request.',
  read_only: 'The token cannot write comments, so the report is only in the summary of this job.',
  failed: 'GitHub did not take the comment, so the report is only in the summary of this job.',
};

const FORK =
  'This pull request comes from a fork, whose token cannot write comments. The report is only in the summary of this job.';

/** One run, with what later steps need. */
interface Run {
  readonly services: Services;
  readonly settings: Settings;
  readonly say: (text: string) => void;
}

async function comment(
  { services, settings, say }: Run,
  pull: PullRequest,
  body: string,
  onlyUpdate: boolean,
): Promise<void> {
  if (pull.isFork) return say(FORK);
  if (settings.token === null) return say(POSTED.read_only);
  const target = { api: settings.api, token: settings.token, pull };
  say(POSTED[await postComment(services, target, body, onlyUpdate)]);
}

async function summarise({ services, settings }: Run, text: string): Promise<void> {
  if (settings.summary !== null) await services.appendText(settings.summary, text);
}

async function pullRequestOf({ services, settings }: Run): Promise<PullRequest | null> {
  return settings.event === null ? null : readPullRequest(await services.readText(settings.event));
}

async function run(state: Run): Promise<number> {
  const { services, settings, say } = state;
  if (settings.eventName === 'pull_request_target') throw new Stop('unfinished', WRONG_EVENT);
  const pull = await pullRequestOf(state);
  if (pull === null) {
    throw new Stop('unfinished', 'There is no pull request to look at. Run this on pull_request.');
  }
  const checked = await check(services, settings);
  const report = checked?.report ?? EMPTY;
  const body = renderComment(report, await linksFor(report));
  if (checked === null) say('No lockfile changed.');
  else await summarise(state, body);
  for (const result of report.results) say(`${result.package}: ${resultSentence(result)}`);
  await comment(state, pull, body, report.results.length === 0);
  const failure = whyFailed(report, checked?.finished ?? true, settings);
  if (failure === null) return 0;
  services.write(`::error title=${NAME}::${logLine(failure)}\n`);
  return 1;
}

/** Why the step fails, or null. An answer that is missing counts when the user asked to be stopped. */
function whyFailed(report: Report, finished: boolean, { failOn }: Settings): string | null {
  if (failOn === 'never') return null;
  if (isFailure(report, failOn)) return `This pull request matches fail-on: ${failOn}.`;
  return finished ? null : 'Some packages could not be checked. The summary says why.';
}

/** A failure of the tool is no reason to stop a pull request, unless the user asked for that. */
async function explain(state: Run, error: unknown): Promise<number> {
  const why = error instanceof Error ? error.message : 'unknown reason';
  const sentence = error instanceof Stop ? why : `The check could not finish, because ${why}.`;
  state.say(sentence);
  await summarise(state, `${COMMENT_MARKER}\n${markdownProse(sentence)}\n`).catch(() => undefined);
  return state.settings.failOn === 'never' ? 0 : 1;
}

export async function runAction(environment: Environment, services: Services): Promise<number> {
  const say = (text: string): void => services.write(`${logLine(text)}\n`);
  let settings: Settings;
  try {
    settings = readSettings(environment);
  } catch (error) {
    say(error instanceof Error ? error.message : 'The settings could not be read.');
    return 1;
  }
  const state = { services, settings, say };
  return run(state).catch((error: unknown) => explain(state, error));
}
