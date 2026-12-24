/** What the engine cannot follow must never end as a bare `no_path`. */
import { describe, expect, it } from 'vitest';
import { analyze } from '../../src/core/analyze.ts';
import type { PackageResult, UnreadableCause } from '../../src/core/result.ts';
import { isPackageResult } from '../../src/core/validate.ts';
import { compareExports, type Files, finish, versionsOf } from './support.ts';

const GO = "exports.go = function () { return 'OLD'; };";
const LOW = "function low() { return 'OLD'; }";

const check = (files: Files, user = "require('sample').run('go');"): PackageResult => {
  const [before, after] = versionsOf(files);
  const consumer = { kind: 'files', files: [{ path: 'app.js', text: user }], aliases: [] } as const;
  const input = { before, after, consumer, dependencies: [], dependencyChanges: [] };
  return finish(analyze(input, { now: () => 0, budgetMs: 1000 }));
};

/** Each of them loads `a.js`, and says in a way that is not a fixed name how to get to it. */
const SIDE_DOORS: readonly (readonly [string, string])[] = [
  ['the list of loaded modules', 'require.cache[name].exports.go()'],
  ['the modules that this one loaded', 'module.children[0].exports.go()'],
  ['the loader of Node', "require('module')._load(name).go()"],
  ['the constructor of a module', 'module.constructor._load(name).go()'],
  ['the main module', 'require.main.require(name).go()'],
  ['a module of WebAssembly', 'WebAssembly.instantiate(name, {})'],
];

const PICKED: readonly (readonly [string, string])[] = [
  ['a name for a member with a computed name', 'const go = name.all[name]; return go();'],
  ['Reflect.apply', 'return Reflect.apply(name.all[name], null, []);'],
];

const unread = ({ read }: PackageResult): readonly (readonly [string, UnreadableCause])[] =>
  read.unreadable.map(({ id, cause }) => [id, cause] as const);

describe('open ends', () => {
  it.each(SIDE_DOORS)('gives may_reach behind %s', (_, code) => {
    const result = check({
      'index.js': `require('./a.js'); exports.run = (name) => ${code};`,
      'a.js': GO,
    });
    expect(result.kind).toBe('may_reach');
    expect(unread(result)).toEqual([['index.js#exports.run', 'dynamic_import']]);
    const site = result.callSites.find(({ use }) => use !== 'import');
    expect(site).toMatchObject({ reach: 'none', openEnds: 1, changed: null });
  });

  it.each(PICKED)('counts a call through %s', (_, code) => {
    const result = check({ 'index.js': `exports.run = (name) => { ${code} };` });
    expect(unread(result)).toEqual([['index.js#exports.run', 'computed_call']]);
  });

  it('gives may_reach next to a call with a computed name', () => {
    const run = 'exports.run = (name, all) => all[name]();';
    const result = check({ 'index.js': `${LOW} exports.other = () => low(); ${run}` });
    expect(result.kind).toBe('may_reach');
  });

  it('keeps no_path when a call with a computed name cannot lead to the data that changed', () => {
    const run = 'exports.run = (name, all) => all[name]();';
    const result = check({ 'index.js': `const text = 'OLD'; exports.text = text; ${run}` });
    expect(result).toMatchObject({ kind: 'no_path', read: { unreadable: [{}] } });
  });

  it.each(['module.parent', 'require.main === module', "module.require('util').types"])(
    'does not count %s',
    (code) => {
      const result = check({
        'index.js': `${LOW} exports.other = () => low(); exports.run = () => ${code};`,
      });
      expect(result).toMatchObject({ kind: 'no_path', read: { unreadable: [] } });
    },
  );
});

/** Code that no way in the graph leads to, although nothing shows that it never runs. */
const LOST: readonly (readonly [string, Files, string])[] = [
  [
    'a member of an object that only its type is asked of',
    { 'index.js': `const all = { low() { return 'OLD'; } }; exports.run = () => typeof all;` },
    'index.js#all.low',
  ],
  [
    'an export of a file that nobody takes',
    { 'index.js': "require('./a.js'); exports.run = () => 1;", 'a.js': GO },
    'a.js#exports.go',
  ],
];

const DEAD: readonly (readonly [string, string])[] = [
  ['a function', LOW],
  ['a variable', "const low = () => 'OLD';"],
  ['a function in a function', "function low() { return [1].map(() => 'OLD'); }"],
  ['a function that only a dead one calls', `${LOW} function mid() { return low(); }`],
  [
    'two functions that call each other',
    `function mid() { return low(); } ${LOW.replace("'OLD'", "'OLD' + mid()")}`,
  ],
];

describe('changed code without a known caller', () => {
  it.each(LOST)('gives may_reach for %s', (_, files, id) => {
    const result = check(files);
    expect(result.kind).toBe('may_reach');
    expect(unread(result)).toEqual([[id, 'no_caller']]);
    expect(isPackageResult(result)).toBe(true);
  });

  it('says the same without a user', () => {
    const [, files] = LOST[1] ?? ['', {}];
    expect(compareExports(...versionsOf(files)).kind).toBe('may_reach');
  });

  it.each(DEAD)('keeps no_path for %s that nothing mentions', (_, code) => {
    const result = check({ 'index.js': `${code} exports.run = () => 1;` });
    expect(result).toMatchObject({ kind: 'no_path', changed: [{}], read: { unreadable: [] } });
  });

  it('takes nothing for dead in a file that runs a text', () => {
    const files = { 'index.js': `${LOW} exports.run = () => 1; exports.any = (a) => eval(a);` };
    expect(unread(check(files))).toEqual([['index.js#low', 'no_caller']]);
  });

  it('keeps no_path when another export leads to the change', () => {
    const result = check({
      'index.js': `${LOW} exports.other = () => low(); exports.run = () => 1;`,
    });
    expect(result).toMatchObject({ kind: 'no_path', read: { unreadable: [] } });
  });
});
