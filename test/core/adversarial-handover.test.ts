import { describe, expect, it, vi } from 'vitest';
import type { Reach } from '../../src/core/result.ts';
import { compareExports, imported, reachOf, sitesFor, versionsOf } from './support.ts';

vi.mock('../../src/core/consumer.ts', () => import('./uses.ts'));

const VIEW = `import other from 'other';
class View { draw() { return 'OLD'; } }
`;

/**
 * The method that changed is never called inside of the package. Code that gets the object can do
 * so, and no name in the package shows it.
 */
const LEAVING: readonly (readonly [string, string, Reach])[] = [
  ['an instance for another package', 'export const run = () => other(new View());', 'name'],
  [
    'a variable with an instance',
    'export const run = () => { const v = new View(); other(v); };',
    'name',
  ],
  ['a class for another package', 'export const run = () => other(View);', 'name'],
  ['a class for the page', "export const run = () => customElements.define('x', View);", 'name'],
  [
    'an instance in an object',
    'export const run = () => other({ a: { view: new View() } });',
    'name',
  ],
  ['an instance in a list', 'export const run = () => other([new View()]);', 'name'],
  ['a list with a name', 'const all = [new View()]; export const run = () => other(all);', 'name'],
  [
    'a new object of another package',
    'export const run = () => new other.Box(new View());',
    'name',
  ],
  ['a callback of the user', 'export const run = (done) => done(null, new View());', 'name'],
  ['a promise', 'export const run = () => new Promise((done) => done(new View()));', 'name'],
  ['an error', 'export const run = () => { throw new View(); };', 'name'],
  ['a generator', 'export const run = function* () { yield new View(); };', 'name'],
  ['a component', 'export const run = () => <View />;', 'name'],
  [
    'this',
    'class Low extends View { go() { other(this); } } export const run = () => { new Low().go(); };',
    'name',
  ],
  ['a class in a global', 'export const run = () => { globalThis.View = View; };', 'name'],
  ['an instance in a global', 'export const run = () => { window.view = new View(); };', 'name'],
  [
    'an instance in an object of the user',
    'export const run = (a) => { a.view = new View(); };',
    'name',
  ],
  // None of these can run the method.
  [
    'a function of the language',
    'export const run = () => Object.keys(new View()).length;',
    'none',
  ],
  [
    'a function of the package',
    'const low = (a) => a.size; export const run = () => low(new View());',
    'none',
  ],
  [
    'a function that the package made',
    'const make = () => (a) => a.size; const low = make(); export const run = () => low(new View());',
    'none',
  ],
  [
    'a variable that only its function reads',
    'export const run = () => { const v = new View(); v.a = 1; return v.a; };',
    'none',
  ],
];

describe('objects that code outside of the package gets', () => {
  it.each(LEAVING)('%s', (_, code, reach) => {
    const [site] = sitesFor({ 'index.js': VIEW + code }, [imported('sample.run')], {
      type: 'module',
    });
    expect(site?.reach).toBe(reach);
  });
});

/** What an export gives counts when nothing is known about the user. */
const GIVEN: readonly (readonly [string, string])[] = [
  ['a class', 'export class run { draw() { return "OLD"; } }'],
  ['a static method', 'export class run { static make() { return "OLD"; } }'],
  ['a member of a function', 'export function run() {} run.make = () => "OLD";'],
  ['an instance', 'export const run = new View();'],
  ['a result', 'export const run = () => new View();'],
  ['a class as a result', 'export const run = () => View;'],
  [
    'a class that is made for the user',
    'export const run = (Base) => class extends Base { draw() { return "OLD"; } };',
  ],
  ['an instance in a result', 'export const run = () => ({ view: new View() });'],
  ['a list as a result', 'export const run = () => [new View()];'],
  ['a promise', 'export const run = async () => new View();'],
  ['a promise that is made by hand', 'export const run = () => Promise.resolve(new View());'],
  ['an object with an instance', 'export const run = { view: new View() };'],
  ['a builder', 'export class run { make() { return new View(); } }'],
  [
    'a builder of a builder',
    'class Low { next() { return new View(); } } export class run { make() { return new Low(); } }',
  ],
  ['a function as a result', 'export const run = () => () => new View();'],
  ['an object with a function', 'export const run = { make: () => new View() };'],
  [
    'a constructor that gives another object',
    'export class run { constructor() { return new View(); } }',
  ],
  [
    'a class on top of the one that is given',
    'const mix = (Base) => class extends Base {}; export const run = mix(View);',
  ],
  [
    'a function with the prototype of a class',
    'const wrap = (C) => { const f = function () { return new C(); }; f.prototype = C.prototype; return f; }; export const run = wrap(View);',
  ],
  ['a setter', 'export class run { set a(v) { this.b = "OLD"; } }'],
];

describe('what an export gives', () => {
  it.each(GIVEN)('%s', (_, code) => {
    const versions = versionsOf({ 'index.js': VIEW + code }, { type: 'module' });
    expect(reachOf(compareExports(...versions, 'import'), 'run')).toBe('name');
  });

  it('counts the members of the whole module apart', () => {
    const text = "module.exports = () => 1; module.exports.make = () => 'OLD';";
    const result = compareExports(...versionsOf({ 'index.js': text }));
    expect(reachOf(result, 'module.exports')).toBe('none');
    expect(reachOf(result, 'make')).toBe('exact');
  });
});

/** `register(run)` and `<run />` in the code of a user, and only then every member counts. */
const HANDED_ON: readonly (readonly [string, string])[] = [
  ['a method of a class', "export class run { draw() { return 'OLD'; } }"],
  ['a static field of a class', "export class run { static code = 'OLD'; }"],
  ['a method of an instance', 'export const run = new View();'],
  ['a member of a function', "export function run() {} run.make = () => 'OLD';"],
];

describe('an export that the user hands on', () => {
  const NAMESPACE = { mode: 'import', members: [] } as const;

  it.each(HANDED_ON)('%s', (_, code) => {
    const uses = [
      imported('sample.run'),
      imported('sample.run', { use: 'read' }),
      imported('sample.run', { use: 'element' }),
      imported('sample', { ...NAMESPACE, use: 'read' }),
    ];
    const sites = sitesFor({ 'index.js': VIEW + code }, uses, { type: 'module' });
    expect(sites.map(({ reach }) => reach)).toEqual(['none', 'name', 'name', 'name']);
  });

  it('counts classes behind a namespace', () => {
    const files = { 'index.js': "export * as low from './a.js';", 'a.js': HANDED_ON[1]?.[1] ?? '' };
    const versions = versionsOf(files, { type: 'module' });
    expect(reachOf(compareExports(...versions, 'import'), 'low')).toBe('name');
  });
});

/** What the module gives away while it is loaded, seen by whoever loads it. */
const AT_LOAD: readonly (readonly [string, string, Reach | undefined])[] = [
  ['a class in a global', 'globalThis.View = View;', 'name'],
  ['an instance in a global', 'globalThis.view = new View();', 'name'],
  ['an instance for another package', 'other(new View());', 'name'],
  ['a class for the page', "customElements.define('x-view', View);", 'name'],
  ['the export of the module', 'globalThis.View = View; export default View;', undefined],
];

describe('objects that are given away while a module is loaded', () => {
  it.each(AT_LOAD)('%s', (_, code, reach) => {
    const versions = versionsOf({ 'index.js': `${VIEW}${code}` }, { type: 'module' });
    const sites = compareExports(...versions, 'import').callSites;
    expect(sites.find(({ use }) => use === 'import')?.reach).toBe(reach);
  });
});
