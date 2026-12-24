import type { PullRequest } from './action-settings.ts';
import { COMMENT_MARKER, LIMITS, SLUG } from './product.ts';
import type { ApiRequest, Services } from './services.ts';

interface Comment {
  readonly id: number;
  readonly body: string;
}

/** What happened to the comment. */
export type Posted = 'created' | 'updated' | 'same' | 'none' | 'read_only' | 'failed';

export interface Target {
  readonly api: string;
  readonly token: string;
  readonly pull: PullRequest;
}

const PER_PAGE = 100;
/** With the request that writes, this makes the three that the token is used for. */
const MOST_PAGES = 2;
/** GitHub answers 404 where a token may not see what it asks for. */
const READ_ONLY = new Set([401, 403, 404]);

type Call = (method: ApiRequest['method'], path: string, body?: string) => Promise<Response>;

function client({ request }: Services, { api, token, pull }: Target): Call {
  return (method, path, body) =>
    request(`${api}/repos/${pull.repository}/issues/${path}`, {
      method,
      headers: {
        accept: 'application/vnd.github+json',
        authorization: `Bearer ${token}`,
        'user-agent': SLUG,
        'x-github-api-version': '2022-11-28',
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify({ body }) }),
      redirect: 'error',
      signal: AbortSignal.timeout(LIMITS.apiMs),
    });
}

/** Our own comment. Anybody can write the marker, so the author must be a bot too. */
function isOurs(value: unknown): value is Comment {
  const { id, body, user } = (value ?? {}) as {
    readonly id?: unknown;
    readonly body?: unknown;
    readonly user?: { readonly type?: unknown } | null;
  };
  const isBot = user?.type === 'Bot';
  return (
    isBot && typeof id === 'number' && typeof body === 'string' && body.startsWith(COMMENT_MARKER)
  );
}

type Search =
  { readonly found: Comment | null; readonly problem: null } | { readonly problem: Posted };

const problemOf = (status: number): Posted => (READ_ONLY.has(status) ? 'read_only' : 'failed');

async function search(call: Call, { pull }: Target): Promise<Search> {
  for (let page = 1; page <= MOST_PAGES; page += 1) {
    const query = `per_page=${PER_PAGE}${page === 1 ? '' : `&page=${page}`}`;
    const response = await call('GET', `${pull.number}/comments?${query}`);
    if (!response.ok) return { problem: problemOf(response.status) };
    const list: unknown = await response.json();
    if (!Array.isArray(list)) return { problem: 'failed' };
    const found = list.find(isOurs);
    if (found !== undefined || list.length < PER_PAGE) {
      return { found: found ?? null, problem: null };
    }
  }
  return { found: null, problem: null };
}

/** GitHub can change the ends of lines and the space at the end of a body. */
const plain = (body: string): string => body.replaceAll('\r\n', '\n').trim();

/** Creates or updates our comment. With `onlyUpdate`, nothing is written when there is none. */
export async function postComment(
  services: Services,
  target: Target,
  body: string,
  onlyUpdate: boolean,
): Promise<Posted> {
  const call = client(services, target);
  try {
    const result = await search(call, target);
    if (result.problem !== null) return result.problem;
    const { found } = result;
    if (found === null && onlyUpdate) return 'none';
    if (found !== null && plain(found.body) === plain(body)) return 'same';
    const response =
      found === null
        ? await call('POST', `${target.pull.number}/comments`, body)
        : await call('PATCH', `comments/${found.id}`, body);
    if (!response.ok) return problemOf(response.status);
    return found === null ? 'created' : 'updated';
  } catch {
    return 'failed';
  }
}
