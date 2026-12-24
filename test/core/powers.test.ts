import { describe, expect, it } from 'vitest';
import type { Manifest, PackageFiles } from '../../src/core/model.ts';
import type { PowerFinding } from '../../src/core/result.ts';
import { pack } from '../fixtures-pack.ts';
import { compareExports, compareFor, type Files, use } from './support.ts';

const versions = (
  before: Files,
  after: Files,
  scripts: Partial<Manifest> = {},
): readonly [PackageFiles, PackageFiles] => [
  pack(before),
  pack(after, { version: '1.0.1', ...scripts }),
];

/** The powers that `after` has and `before` does not, for one file of code each. */
function powersOf(before: string, after: string): readonly PowerFinding[] {
  const [old, now] = versions({ 'index.js': before }, { 'index.js': after });
  return compareExports(old, now).powers;
}

const short = ({ power, line, detail }: PowerFinding): string => `${power} ${line} ${detail}`;

const PLAIN = 'exports.run = () => 1;';

describe('what new code can do', () => {
  it.each([
    ["exports.run = () => require('child_process').exec('a');", 'child_process 1 child_process'],
    ["const { get } = require('node:https');\nexports.run = get;", 'network 1 node:https'],
    ['exports.run = () => 1;\nexports.load = () => fetch("/a");', 'network 2 fetch'],
    ['exports.run = () => new globalThis.WebSocket(1);', 'network 1 WebSocket'],
    ["const fs = require('fs');\nexports.run = () => fs.rmSync('a');", 'file_write 2 fs.rmSync'],
    [
      "const { promises } = require('fs');\nexports.run = () => promises.writeFile('a', 'b');",
      'file_write 2 fs.promises.writeFile',
    ],
    ["const { unlink } = require('fs/promises');", 'file_write 1 fs/promises.unlink'],
    ['exports.run = (a) => eval(a);', 'eval 1 eval'],
    ['exports.run = (a) => new Function(a);', 'eval 1 Function'],
    ["exports.run = (a) => require('vm').runInNewContext(a);", 'eval 1 vm.runInNewContext'],
    ['exports.run = () => process.env.HOME;', 'environment 1 process.env.HOME'],
    ['const { env } = process;\nexports.run = () => env.HOME;', 'environment 1 process.env'],
    ["exports.run = require('./build/a.node');", 'native_addon 1 ./build/a.node'],
    ["exports.run = require('node-gyp-build')(__dirname);", 'native_addon 1 node-gyp-build'],
    ['exports.run = (a) => process.dlopen(module, a);', 'native_addon 1 process.dlopen'],
  ])('lists %s', (code, line) => {
    expect(powersOf(PLAIN, code).map(short)).toContain(line);
    expect(powersOf(code, `${code} exports.more = 1;`)).toEqual([]);
  });

  it.each([
    ['a check for a name', "exports.run = () => typeof fetch === 'function';"],
    ['the build that is asked for', "exports.run = () => process.env.NODE_ENV === 'test';"],
    ['reading a file', "exports.run = () => require('fs').readFileSync('a');"],
    [
      'a function that is named like a global one',
      'function fetch() {} exports.run = () => fetch();',
    ],
    ['a member that is named like a global one', 'exports.run = (a) => a.fetch();'],
    ['the way to the global object', "exports.run = Function('return this')();"],
    ['words in text', "exports.run = () => 'fetch eval child_process';"],
  ])('leaves out %s', (_, code) => {
    expect(powersOf(PLAIN, code)).toEqual([]);
  });

  it('gives one line for a power and one for each variable of the environment', () => {
    const code = `exports.run = () => [process.env.A, process.env.B, process.env.A];
      exports.load = () => [fetch('/a'), fetch('/b')];`;
    expect(powersOf(PLAIN, code).map(short)).toEqual([
      'environment 1 process.env.A',
      'environment 1 process.env.B',
      'network 2 fetch',
    ]);
  });

  it('says nothing about one variable when all of them could be read before', () => {
    const old = 'exports.run = () => Object.keys(process.env);';
    expect(powersOf(old, 'exports.run = () => process.env.HOME;')).toEqual([]);
  });

  it('says nothing about code that moved to another file', () => {
    const code = "exports.run = () => fetch('/a');";
    const [old, now] = versions(
      { 'index.js': code },
      { 'index.js': "module.exports = require('./low.js');", 'low.js': code },
    );
    expect(compareExports(old, now).powers).toEqual([]);
  });

  it('leaves out files that the code of the user does not load', () => {
    const files = { 'index.js': PLAIN, 'other.js': "exports.run = () => fetch('/a');" };
    const [old, now] = versions({ 'index.js': PLAIN }, files);
    expect(compareFor([use('sample.run')], old, now).powers).toEqual([]);
  });
});

describe('install scripts', () => {
  const manifest = `{\n  "name": "sample",\n  "scripts": {\n    "postinstall": "node a.js"\n  }\n}`;
  const files = { 'index.js': PLAIN, 'package.json': manifest };
  const finding = { power: 'install_script', package: 'sample@1.0.1', file: 'package.json' };

  it('are listed when they are new', () => {
    const scripts = { postinstall: 'node a.js', test: 'vitest', prepare: 'make' };
    const [old, now] = versions(files, files, { scripts });
    const { kind, powers } = compareExports(old, now);
    expect(kind).toBe('unchanged');
    expect(powers).toEqual([{ ...finding, line: 4, detail: 'postinstall: node a.js' }]);
  });

  it('are listed when they run something else, and not when they stay the same', () => {
    const old = pack(files, { scripts: { install: 'node a.js', preinstall: 'node b.js' } });
    const scripts = { install: 'node c.js', preinstall: 'node b.js' };
    const now = pack(files, { version: '1.0.1', scripts });
    expect(compareExports(old, now).powers.map(({ detail }) => detail)).toEqual([
      'install: node c.js',
    ]);
  });

  it('are listed for a package that cannot be read', () => {
    const [old, now] = versions(
      { 'a.js': PLAIN },
      { 'a.js': PLAIN },
      { scripts: { install: 'a' } },
    );
    const { kind, powers } = compareExports(old, now);
    expect(kind).toBe('cannot_read');
    expect(powers).toEqual([{ ...finding, line: 1, detail: 'install: a' }]);
  });

  it('are listed for a dependency that changed', () => {
    const [old, now] = versions({ 'index.js': PLAIN }, { 'index.js': PLAIN });
    const before = pack({ 'index.js': PLAIN }, { name: 'low', version: '2.0.0' });
    const scripts = { postinstall: 'node a.js' };
    const after = pack({ 'index.js': PLAIN }, { name: 'low', version: '2.0.1', scripts });
    const { powers } = compareFor([use('sample.run')], old, now, {
      dependencies: [{ before, after }],
    });
    expect(powers).toMatchObject([{ package: 'low@2.0.1', detail: 'postinstall: node a.js' }]);
  });

  it('count a build that npm starts on its own', () => {
    const code = { 'index.js': PLAIN };
    const now = { ...pack(code, { version: '1.0.1' }), assets: ['binding.gyp'] };
    expect(compareExports(pack(code), now).powers).toMatchObject([
      { power: 'install_script', detail: 'install: node-gyp rebuild' },
    ]);
  });
});
