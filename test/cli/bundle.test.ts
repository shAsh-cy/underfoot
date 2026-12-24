import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type AstNode, isNode } from '../../src/core/ast.ts';
import { parseFile } from '../../src/core/parse.ts';

/** What an installation holds: the bundles and the manifest, and no other module anywhere. */
let folder = '';

beforeAll(() => {
  folder = mkdtempSync(path.join(tmpdir(), 'installed-'));
  cpSync('dist', path.join(folder, 'dist'), { recursive: true });
  cpSync('package.json', path.join(folder, 'package.json'));
});
afterAll(() => rmSync(folder, { recursive: true, force: true }));

function start(entry: string, args: readonly string[]) {
  const { status, stdout, stderr } = spawnSync(
    process.execPath,
    [path.join(folder, 'dist', entry), ...args],
    { cwd: folder, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: folder } },
  );
  return { status, stdout, stderr };
}

describe('the committed bundles', () => {
  it('show help from an empty folder without any installed module', () => {
    const { status, stdout, stderr } = start('cli.js', ['--help']);
    expect([status, stderr]).toEqual([0, '']);
    expect(stdout).toContain('Exit codes');
  });

  it('start as a program of their own and know their version', () => {
    const { version } = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };
    expect(start('cli.js', ['--version'])).toMatchObject({ status: 0, stdout: `${version}\n` });
    expect(readFileSync('dist/cli.js', 'utf8')).toMatch(/^#!\/usr\/bin\/env node\n/);
  });

  it('end the Action without a failure when there is no pull request', () => {
    const { status, stdout } = start('action.js', []);
    expect([status, stdout]).toEqual([
      0,
      'There is no pull request to look at. Run this on pull_request.\n',
    ]);
  });

  it.each(['cli.js', 'action.js'])('%s cannot run code that it reads', (name) => {
    const outcome = parseFile(name, readFileSync(`dist/${name}`, 'utf8'));
    if (outcome.status !== 'parsed') throw new Error(`${name} is not parsed`);
    const nodes = [...nodesOf(outcome.program)];
    const called = nodes
      .filter(({ type }) => type === 'CallExpression' || type === 'NewExpression')
      .map(({ callee }) => (isNode(callee) ? callee.name : null));
    expect(called.filter((one) => /^(?:eval|Function|require)$/.test(String(one)))).toEqual([]);
    expect(nodes.filter(({ type }) => type === 'ImportExpression')).toEqual([]);
    const sources = nodes
      .filter(({ type }) => type === 'ImportDeclaration')
      .map(({ source }) => (isNode(source) ? String(source.value) : ''));
    expect(
      sources.filter((one) => !/^node:(?:child_process|crypto|fs|os|path|util)/.test(one)),
    ).toEqual([]);
  });
});

/** Every node of a tree, without recursion, because a bundle nests deeply. */
function* nodesOf(root: AstNode): Generator<AstNode> {
  const open: unknown[] = [root];
  for (let value = open.pop(); value !== undefined; value = open.pop()) {
    if (Array.isArray(value)) open.push(...value);
    else if (isNode(value)) {
      yield value;
      open.push(...Object.values(value).filter((one) => one !== undefined && one !== value));
    }
  }
}
