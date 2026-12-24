import { FAIL_ON, type FailOn } from './cli-report.ts';
import { Stop } from './cli-stop.ts';

export type Environment = Readonly<Record<string, string | undefined>>;

export interface PullRequest {
  /** `owner/name` of the repository that the pull request wants to change. */
  readonly repository: string;
  readonly number: number;
  /** The branch is in another repository, so the token can only read. */
  readonly isFork: boolean;
}

export interface Settings {
  readonly root: string;
  readonly summary: string | null;
  readonly event: string | null;
  readonly eventName: string | null;
  readonly api: string;
  readonly token: string | null;
  readonly failOn: FailOn;
}

const present = (value: string | undefined): string | null => {
  const text = value?.trim() ?? '';
  return text === '' ? null : text;
};

/** Reads what the runner sets. An input `fail-on` arrives as `INPUT_FAIL-ON`. */
export function readSettings(environment: Environment): Settings {
  const failOn = present(environment['INPUT_FAIL-ON']) ?? 'never';
  const known = FAIL_ON.find((one) => one === failOn);
  if (known === undefined) {
    throw new Stop('usage', `The input fail-on takes ${FAIL_ON.join(', ')}, and not ${failOn}.`);
  }
  return {
    root: present(environment.GITHUB_WORKSPACE) ?? '.',
    summary: present(environment.GITHUB_STEP_SUMMARY),
    event: present(environment.GITHUB_EVENT_PATH),
    eventName: present(environment.GITHUB_EVENT_NAME),
    api: present(environment.GITHUB_API_URL) ?? 'https://api.github.com',
    token: present(environment['INPUT_GITHUB-TOKEN']),
    failOn: known,
  };
}

interface EventFile {
  readonly repository?: { readonly full_name?: unknown };
  readonly pull_request?: {
    readonly number?: unknown;
    readonly head?: { readonly repo?: { readonly full_name?: unknown } | null };
  };
}

/** It becomes part of an address, so `..` must not be in the place of a name. */
const REPOSITORY = /^(?!\.\.?\/)[\w.-]+\/(?!\.\.?$)[\w.-]+$/;

/** The pull request in the event file, or null for every other event. */
export function readPullRequest(text: string): PullRequest | null {
  const event = JSON.parse(text) as EventFile | null;
  const repository = event?.repository?.full_name;
  const number = event?.pull_request?.number;
  const isNamed = typeof repository === 'string' && REPOSITORY.test(repository);
  if (!isNamed || typeof number !== 'number' || !Number.isSafeInteger(number)) return null;
  /** The repository of the branch is null when it was deleted. */
  return { repository, number, isFork: event?.pull_request?.head?.repo?.full_name !== repository };
}
