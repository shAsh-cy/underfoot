/** Everything as it runs for a user, from git history to the comment. Only the network is recorded. */
import { readFileSync, writeFileSync } from 'node:fs';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FetchLike } from '../../src/acquire/contract.ts';
import { loadPair } from '../../src/acquire/pair.ts';
import { createRegistry } from '../../src/acquire/registry.ts';
import { runAction } from '../../src/action-run.ts';
import { runCli } from '../../src/cli-run.ts';
import type { Report } from '../../src/core/result.ts';
import { LIMITS } from '../../src/product.ts';
import { decodeShare } from '../../src/render/share.ts';
import { createServices, type Services } from '../../src/services.ts';
import { recordedFetch } from '../acquire/recorded.ts';
import { type Files, TestRepository } from '../cli/repository.ts';
import { lockOf, TOOLS } from '../node/locks.ts';
import { FakeApi } from './api.ts';
import { Marked } from './marked.ts';

const api = new FakeApi(5242);
afterAll(() => api.close());
beforeEach(() => api.reset());

const repositories: TestRepository[] = [];
afterEach(() => {
  for (const one of repositories.splice(0)) one.remove();
});

interface Run {
  readonly code: number;
  readonly out: string;
  readonly errors: string;
}

/** The real services, with recorded answers in place of the network. */
async function withServices(
  fetch: FetchLike,
  run: (services: Services) => Promise<number>,
): Promise<Run> {
  const [out, errors]: [string[], string[]] = [[], []];
  const registry = createRegistry({ fetch, cache: null, limits: LIMITS });
  const code = await run({
    ...createServices({ cache: false }),
    loadPair: (request) => loadPair(registry, request),
    write: (text) => void out.push(text),
    warn: (text) => void errors.push(text),
  });
  return { code, out: out.join(''), errors: errors.join('') };
}

function pullRequest(base: Files, change: Files): TestRepository {
  const repository = TestRepository.forPullRequest(base, change);
  repositories.push(repository);
  return repository;
}

async function act(root: string, fetch: FetchLike): Promise<Run & { readonly summary: string }> {
  const [event, summary] = [`${root}/.git/event.json`, `${root}/.git/summary.md`];
  writeFileSync(event, readFileSync('test/action/dependabot-event.json', 'utf8'));
  writeFileSync(summary, '');
  const environment = {
    GITHUB_WORKSPACE: root,
    GITHUB_EVENT_PATH: event,
    GITHUB_EVENT_NAME: 'pull_request',
    GITHUB_STEP_SUMMARY: summary,
    GITHUB_API_URL: api.url,
    'INPUT_GITHUB-TOKEN': 'token-for-tests',
  };
  const run = await withServices(fetch, (services) => runAction(environment, services));
  return { ...run, summary: readFileSync(summary, 'utf8') };
}

const manifest = (version: string): string =>
  JSON.stringify({ name: 'app', version: '1.0.0', dependencies: { jsonwebtoken: version } });

const APP = `const jwt = require('jsonwebtoken');
jwt.sign({ a: 1 }, 'secret', {}, () => {});
jwt.decode('a.b.c');
`;

describe.each(TOOLS)('an upgrade that is written in %s', (lockfile) => {
  const start = (): TestRepository =>
    pullRequest(
      {
        'app.js': APP,
        'package.json': manifest('9.0.2'),
        [lockfile]: lockOf('jwt-before', lockfile),
      },
      { 'package.json': manifest('9.0.3'), [lockfile]: lockOf('jwt-after', lockfile) },
    );

  it('is followed into the dependency that moved, and names the line that reaches it', async () => {
    const { code, errors, summary } = await act(start().root, recordedFetch);
    expect([code, errors]).toEqual([0, '']);
    expect(api.comments.map(({ body }) => body)).toEqual([summary]);
    expect(summary).toContain('1 of your 2 call sites reaches code that changed.');
    expect(summary).toContain('app.js:2');
    expect(summary).toContain('SignStream');
    expect(summary).not.toContain('app.js:3');
  });

  it('gives the same result in the Action and on the command line', async () => {
    const { root } = start();
    const { summary } = await act(root, recordedFetch);
    const fragment = /report\/#([\w-]+)/.exec(summary)?.[1] ?? '';
    const cli = await withServices(recordedFetch, (services) =>
      runCli(['--since', 'main', '--in', root, '--json'], services),
    );
    expect([cli.code, cli.errors]).toEqual([0, '']);
    const { results }: Report = JSON.parse(cli.out);
    expect(results.map((one) => [one.package, one.kind])).toEqual([['jsonwebtoken', 'reaches']]);
    expect(await decodeShare(fragment)).toMatchObject({
      status: 'ok',
      shared: { result: results[0], shortened: false },
    });
  });
});

describe('a package and a repository that leave a mark when they run', () => {
  it('are compared without running any of it', async () => {
    const marked = new Marked();
    try {
      const { root } = pullRequest(...marked.repository());
      const { code, errors, summary } = await act(root, marked.fetch);
      expect([code, errors]).toEqual([0, '']);
      expect(summary).toContain('app.js:3');
      expect(marked.hasRun).toBe(false);
      marked.runForReal();
      expect(marked.hasRun).toBe(true);
    } finally {
      marked.remove();
    }
  });
});
