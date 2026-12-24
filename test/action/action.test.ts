import { readFileSync, writeFileSync } from 'node:fs';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runAction } from '../../src/action-run.ts';
import { COMMENT_MARKER, REPORT_URL } from '../../src/product.ts';
import { decodeShare } from '../../src/render/share.ts';
import type { Services } from '../../src/services.ts';
import { type Files, lockfile, TestRepository } from '../cli/repository.ts';
import { type TestServices, testServices } from '../cli/services.ts';
import { sample } from '../render/samples.ts';
import { FakeApi } from './api.ts';

const api = new FakeApi(5240);
afterAll(() => api.close());
beforeEach(() => api.reset());

const repositories: TestRepository[] = [];
afterEach(() => {
  for (const one of repositories.splice(0)) one.remove();
});

const GLOB = `import pm from 'picomatch';\npm('*');\n`;
const BEFORE = lockfile({ picomatch: '4.0.6', eslint: '10.1.0' });
const AFTER = lockfile({ picomatch: '4.0.7', eslint: '10.1.0' });
const TOKEN = 'token-for-tests';

interface Setup {
  readonly base?: Files;
  readonly change?: Files;
  readonly environment?: Readonly<Record<string, string>>;
  readonly event?: (event: Record<string, unknown>) => unknown;
  readonly services?: Partial<Services>;
}

interface Outcome {
  readonly code: number;
  readonly summary: string;
  readonly log: string;
  readonly services: TestServices;
}

function prepare({ base, change }: Setup): TestRepository {
  const repository = TestRepository.forPullRequest(
    { 'src/glob.ts': GLOB, 'package-lock.json': BEFORE, ...base },
    { 'package-lock.json': AFTER, ...change },
  );
  repositories.push(repository);
  return repository;
}

/** Runs the Action as the runner does: with environment variables and files. */
async function act(setup: Setup = {}, repository = prepare(setup)): Promise<Outcome> {
  const { root } = repository;
  const [event, summary] = [`${root}/.git/event.json`, `${root}/.git/summary.md`];
  const recorded = JSON.parse(readFileSync('test/action/dependabot-event.json', 'utf8'));
  writeFileSync(event, JSON.stringify(setup.event?.(recorded) ?? recorded));
  writeFileSync(summary, '');
  const services = testServices(setup.services);
  const code = await runAction(
    {
      GITHUB_WORKSPACE: root,
      GITHUB_EVENT_PATH: event,
      GITHUB_EVENT_NAME: 'pull_request',
      GITHUB_STEP_SUMMARY: summary,
      GITHUB_API_URL: api.url,
      'INPUT_GITHUB-TOKEN': TOKEN,
      'INPUT_FAIL-ON': 'never',
      ...setup.environment,
    },
    services,
  );
  return { code, summary: readFileSync(summary, 'utf8'), log: services.out.join(''), services };
}

const LIST = 'GET /41/comments?per_page=100';
const bot = (id: number, body: string) => ({ id, body, user: { type: 'Bot' as const } });

describe('a Dependabot pull request', () => {
  it('gets one comment, with a link that holds the result', async () => {
    const { code, summary, log, services } = await act();
    expect(code).toBe(0);
    expect(services.loaded.map(({ name, from, to }) => [name, from, to])).toEqual([
      ['picomatch', '4.0.6', '4.0.7'],
    ]);
    expect(api.calls).toEqual([LIST, 'POST /41/comments']);
    expect(api.received.every((one) => one.authorization === `Bearer ${TOKEN}`)).toBe(true);
    const [comment] = api.comments;
    expect(comment?.body).toBe(summary);
    expect(summary).toMatch(/^<!-- [a-z]+:report -->\n2 of your 3 call sites reach code/);
    expect(log).toContain('picomatch: 2 of your 3 call sites reach code that changed.');
    expect(log).not.toMatch(/::|token-for-tests/);
    const fragment = new RegExp(`${REPORT_URL}#([\\w-]+)`).exec(summary)?.[1] ?? '';
    expect(await decodeShare(fragment)).toMatchObject({
      status: 'ok',
      shared: { result: sample('reaches'), shortened: false },
    });
  });

  it('gets the same comment updated, and never one of somebody else', async () => {
    api.comments = [
      { id: 1, body: `${COMMENT_MARKER}\nmine`, user: { type: 'User' } },
      bot(2, `A quote of ${COMMENT_MARKER}`),
      bot(3, `${COMMENT_MARKER}\nolder`),
    ];
    const { code, summary } = await act();
    expect(code).toBe(0);
    expect(api.calls).toEqual([LIST, 'PATCH /comments/3']);
    expect(api.comments.map((one) => one.body)).toEqual([
      `${COMMENT_MARKER}\nmine`,
      `A quote of ${COMMENT_MARKER}`,
      summary,
    ]);
  });

  it('is not written to when there is nothing new', async () => {
    const repository = prepare({});
    const { summary } = await act({}, repository);
    api.comments = [bot(5, summary.trimEnd().replaceAll('\n', '\r\n'))];
    api.received.length = 0;
    const { code, log } = await act({}, repository);
    expect([code, api.calls]).toEqual([0, [LIST]]);
    expect(log).toContain('already says this');
  });

  it('looks at a second page of comments, and never at a third', async () => {
    const others = Array.from({ length: 100 }, (_, index) => bot(index, 'text'));
    api.comments = [...others, bot(500, `${COMMENT_MARKER}\nolder`)];
    await act();
    expect(api.calls).toEqual([LIST, `${LIST}&page=2`, 'PATCH /comments/500']);
    api.reset();
    api.comments = [...others, ...others, ...others];
    await act();
    expect(api.calls).toEqual([LIST, `${LIST}&page=2`, 'POST /41/comments']);
  });
});

describe('nothing to say', () => {
  it('writes nothing when no lockfile changed', async () => {
    const { code, summary, services } = await act({ change: { 'package-lock.json': BEFORE } });
    expect([code, summary, api.calls, services.loaded]).toEqual([0, '', [LIST], []]);
  });

  it('corrects an older comment when the change is gone', async () => {
    api.comments = [bot(3, `${COMMENT_MARKER}\nolder`)];
    await act({ change: { 'package-lock.json': BEFORE } });
    expect(api.calls).toEqual([LIST, 'PATCH /comments/3']);
    expect(api.comments[0]?.body).toContain('No package that your code uses changed.');
  });

  it('uses only the summary when no changed package is imported', async () => {
    const change = { 'package-lock.json': lockfile({ picomatch: '4.0.6', eslint: '10.2.0' }) };
    const { summary, services } = await act({ change });
    expect([api.calls, services.loaded]).toEqual([[LIST], []]);
    expect(summary).toContain('1 package changed and was not compared.');
    expect(summary).toContain('- `eslint`: not imported by your code');
  });

  it('says in the summary that a lockfile is not supported', async () => {
    const change = { 'package-lock.json': BEFORE, 'yarn.lock': 'text' };
    expect((await act({ change })).summary).toContain('`yarn.lock` is not supported yet');
  });
});

describe('a token that cannot write', () => {
  it('is not used at all for a fork', async () => {
    const fork = (event: Record<string, unknown>) => ({
      ...event,
      pull_request: { number: 41, head: { repo: { full_name: 'someone/shop' } } },
    });
    const { code, summary, log } = await act({ event: fork });
    expect([code, api.calls]).toEqual([0, []]);
    expect(summary).toContain('2 of your 3 call sites');
    expect(log).toContain('comes from a fork');
  });

  it.each([401, 403, 404])('leaves the report in the summary on %i', async (status) => {
    api.failing.set('POST', status);
    const { code, summary, log } = await act();
    expect([code, summary.includes('2 of your 3 call sites')]).toEqual([0, true]);
    expect(log).toContain('The token cannot write comments');
  });

  it('makes no request without a token', async () => {
    const { code, log } = await act({ environment: { 'INPUT_GITHUB-TOKEN': ' ' } });
    expect([code, api.calls]).toEqual([0, []]);
    expect(log).toContain('The token cannot write comments');
  });
});

describe('GitHub does not answer as it should', () => {
  it.each([
    ['GET', 500, [LIST]],
    ['GET', 302, [LIST]],
    ['POST', 502, [LIST, 'POST /41/comments']],
  ])('%s with %i still gives a summary and no failure', async (method, status, calls) => {
    api.failing.set(method, status);
    const { code, summary, log } = await act({ environment: { 'INPUT_FAIL-ON': 'broken_import' } });
    expect([code, api.calls]).toEqual([0, calls]);
    expect(summary).toContain('2 of your 3 call sites');
    expect(log).toContain('GitHub did not take the comment');
  });

  it('survives an answer that is no list and an address that is dead', async () => {
    const request = async (): Promise<Response> => Response.json({ message: 'odd' });
    expect((await act({ services: { request } })).log).toContain('did not take the comment');
    const environment = { GITHUB_API_URL: 'http://127.0.0.1:1' };
    expect((await act({ environment })).code).toBe(0);
  });
});

describe('fail-on', () => {
  it.each([
    ['reaches', 1],
    ['broken_import', 0],
    ['never', 0],
  ])('%s ends with %i when changed code is reached', async (failOn, expected) => {
    const { code, log } = await act({ environment: { 'INPUT_FAIL-ON': failOn } });
    expect(code).toBe(expected);
    expect(api.calls).toHaveLength(2);
    expect(log.includes('::error title=')).toBe(expected === 1);
  });

  it('fails when a package could not be checked, only if asked to', async () => {
    const setup: Setup = {
      base: { 'a.ts': `import 'offline';`, 'package-lock.json': lockfile({ offline: '1.0.0' }) },
      change: { 'package-lock.json': lockfile({ offline: '1.0.1' }) },
    };
    expect((await act(setup)).code).toBe(0);
    const strict = await act({ ...setup, environment: { 'INPUT_FAIL-ON': 'reaches' } });
    expect(strict.code).toBe(1);
    expect(strict.log).toContain('Some packages could not be checked.');
  });

  it('refuses a value that does not exist', async () => {
    const { code, log } = await act({ environment: { 'INPUT_FAIL-ON': 'al::ways' } });
    expect([code, api.calls]).toEqual([1, []]);
    expect(log).toBe('The input fail-on takes broken_import, reaches, never, and not al: :ways.\n');
  });
});

describe('a run that cannot work', () => {
  it('explains a checkout without the base commit', async () => {
    const repository = new TestRepository();
    repositories.push(repository);
    repository.commit('Only one', { 'package-lock.json': AFTER });
    const { code, summary, log } = await act({}, repository);
    expect([code, api.calls]).toEqual([0, []]);
    expect(summary).toContain('Set `fetch-depth:` 2 in the checkout step.');
    expect(log).toContain('Set fetch-depth: 2 in the checkout step.');
    const strict = await act({ environment: { 'INPUT_FAIL-ON': 'reaches' } }, repository);
    expect(strict.code).toBe(1);
  });

  it.each<readonly [string, Setup]>([
    ['no pull request', { event: () => ({ repository: { full_name: 'octo-org/shop' } }) }],
    ['an odd repository name', { event: (one) => ({ ...one, repository: { full_name: '../x' } }) }],
    ['no event file', { environment: { GITHUB_EVENT_PATH: '' } }],
  ])('explains %s', async (_, setup) => {
    const { code, summary } = await act(setup);
    expect([code, api.calls]).toEqual([0, []]);
    expect(summary).toContain('There is no pull request to look at.');
  });

  it('refuses the event with a stronger token', async () => {
    const environment = { GITHUB_EVENT_NAME: 'pull_request_target' };
    const { summary, services } = await act({ environment });
    expect(summary).toContain('not on `pull_request_target.`');
    expect(services.loaded).toEqual([]);
  });

  it('writes no command from an error while one package is compared', async () => {
    const analyze = (): never => {
      throw new Error('a\n::stop-commands::x');
    };
    const { code, summary, services } = await act({ services: { analyze } });
    expect(code).toBe(0);
    expect(services.errors.join('')).toMatch(/^picomatch: a[^\n]*stop-commands[^\n]*\n$/);
    expect(services.errors.join('')).not.toContain('::');
    expect(summary).toContain('The reason is not known');
  });

  it('writes no command and no Markdown from an error', async () => {
    const readRepository = async (): Promise<never> => {
      throw new Error('a\n::set-output name=x::@octocat <b>%0A');
    };
    const { code, summary, log } = await act({ services: { readRepository } });
    expect(code).toBe(0);
    expect(log).not.toMatch(/^::|::set/m);
    expect(log).toContain('%250A');
    expect(summary).toContain('because a `::set-output` `name=x::@octocat` `<b>%0A.`');
  });
});
