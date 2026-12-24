import { describe, expect, it, vi } from 'vitest';
import type { Reach } from '../../src/core/result.ts';
import { imported, sitesFor, use } from './support.ts';

vi.mock('../../src/core/consumer.ts', () => import('./uses.ts'));

type Program = readonly [what: string, code: string, reach: Reach];

const CHANGED = "function changed() { return 'OLD'; }\n";

const VALUES: readonly Program[] = [
  ['||=', 'let a; a ||= changed; exports.run = () => a();', 'exact'],
  ['??=', 'let a = null; a ??= changed; exports.run = () => a();', 'exact'],
  ['&&=', 'let a = 1; a &&= changed; exports.run = () => a();', 'exact'],
  ['||= in a function', 'const a = {}; exports.run = () => (a.b ||= changed)();', 'exact'],
  ['the value of an assignment', 'let a; exports.run = () => (a = changed)();', 'exact'],
  ['the last value of a sequence', 'let a; exports.run = () => (a = 1, changed)();', 'exact'],
  ['a list pattern', 'const [, a] = [1, changed]; exports.run = () => a();', 'exact'],
  [
    'a pattern in a pattern',
    'const { a: { b } } = { a: { b: changed } }; exports.run = () => b();',
    'exact',
  ],
  ['a pattern with a default', 'const { a = changed } = {}; exports.run = () => a();', 'exact'],
  [
    'the rest of an object',
    'const { a, ...rest } = { a: 1, b: changed }; exports.run = () => rest.b();',
    'exact',
  ],
  [
    'a pattern in an assignment',
    'let a; ({ a } = { a: changed }); exports.run = () => a();',
    'exact',
  ],
  [
    'a pattern over the result of a function',
    'const make = () => ({ a: changed }); const { a } = make(); exports.run = () => a();',
    'exact',
  ],
  ['a list with a spread', 'const [a] = [...[changed]]; exports.run = () => a();', 'exact'],
  ['a call in a spread argument', 'exports.run = () => Math.max(...[changed()]);', 'exact'],
  ['a choice', 'exports.run = (a) => (a ? changed : String)();', 'exact'],
  ['an optional call', 'const a = { b: changed }; exports.run = () => a?.b?.();', 'exact'],
  ['a tagged template', `const tag = () => changed(); exports.run = () => tag\`a\${1}\`;`, 'exact'],
  ['a call inside a template', `exports.run = () => \`a\${changed()}\`;`, 'exact'],
  ['a call in a tagged template', `exports.run = () => String.raw\`a\${changed()}\`;`, 'exact'],
  [
    'a class inside an expression',
    'exports.run = () => new (class { go() { return changed(); } })().go();',
    'exact',
  ],
  [
    'a class with a field that calls',
    'exports.run = () => new (class { a = changed(); })();',
    'exact',
  ],
  ['a default for a parameter', 'exports.run = (a = changed()) => a;', 'exact'],
  ['a loop over functions', 'exports.run = () => { for (const a of [changed]) a(); };', 'exact'],
  ['a loop into a variable', 'exports.run = () => { let a; for (a of [changed]) a(); };', 'exact'],
  [
    'a loop over keys',
    'const t = { a: changed }; exports.run = () => { for (const k in t) t[k](); };',
    'exact',
  ],
  ['a caught error', 'exports.run = () => { try { throw changed; } catch (e) { e(); } };', 'exact'],
];

const KEYS: readonly Program[] = [
  [
    'a symbol',
    "const k = Symbol('k'); const t = { [k]: changed }; exports.run = () => t[k]();",
    'exact',
  ],
  [
    'one of two symbols with one description',
    "const a = Symbol('k'), b = Symbol('k'); const t = { [a]: String, [b]: changed }; exports.run = () => t[b]();",
    'exact',
  ],
  [
    'the other one of two symbols',
    "const a = Symbol('k'), b = Symbol('k'); const t = { [a]: String, [b]: changed }; exports.run = () => t[a]();",
    'none',
  ],
  [
    'a symbol without a description',
    'const k = Symbol(); const t = { [k]: changed }; exports.run = () => t[k]();',
    'exact',
  ],
  [
    'a symbol of the registry',
    "const t = { [Symbol.for('k')]: changed }; exports.run = () => t[Symbol.for('k')]();",
    'exact',
  ],
  ['a constant', "const k = 'go'; const t = { go: changed }; exports.run = () => t[k]();", 'exact'],
  [
    'a constant in an object',
    "const k = { a: 'go' }; const t = { go: changed }; exports.run = () => t[k.a]();",
    'exact',
  ],
  [
    'a sum of a text and a name',
    "const t = { goNow: changed }; exports.run = (a) => t['go' + a]();",
    'exact',
  ],
  ['a number', 'const t = [String, changed]; exports.run = () => t[1]();', 'exact'],
  [
    'a number that is worked out',
    'const t = [String, changed]; exports.run = (i) => t[i + 1]();',
    'exact',
  ],
  [
    'a key of a list of names',
    "const t = { go: changed }; exports.run = () => { for (const k of ['go']) t[k](); };",
    'exact',
  ],
];

const THIS: readonly Program[] = [
  [
    'this in a static method',
    'class A { static go() { return this.low(); } static low() { return changed(); } } exports.run = () => A.go();',
    'exact',
  ],
  [
    'this in a static block',
    'class A { static { this.go = changed; } } exports.run = () => A.go();',
    'exact',
  ],
  [
    'this in a field that is an arrow function',
    'class A { go = () => this.low(); low() { return changed(); } } exports.run = () => new A().go();',
    'exact',
  ],
  [
    'super in a static method',
    'class B { static go() { return changed(); } } class A extends B { static go() { return super.go(); } } exports.run = () => A.go();',
    'exact',
  ],
  [
    'super in a field that is an arrow function',
    'class B { low() { return changed(); } } class A extends B { go = () => super.low(); } exports.run = () => new A().go();',
    'exact',
  ],
  [
    'super in an object',
    'const b = { go() { return changed(); } }; const a = { __proto__: b, go() { return super.go(); } }; exports.run = () => a.go();',
    'name',
  ],
  [
    'this in a method of an object',
    'const a = { go() { return this.low(); }, low() { return changed(); } }; exports.run = () => a.go();',
    'exact',
  ],
  [
    'this in a function that gets it from call',
    'function go() { return this.low(); } const a = { low: changed }; exports.run = () => go.call(a);',
    'exact',
  ],
  [
    'this in a constructor function',
    'function A() { this.low = changed; } A.prototype.go = function () { return this.low(); }; exports.run = () => new A().go();',
    'exact',
  ],
];

const HELPERS: readonly Program[] = [
  [
    '_createClass of Babel',
    `function A() {} _createClass(A, [{ key: 'go', value: function go() { return changed(); } }]);
      exports.run = () => new A().go();`,
    'exact',
  ],
  [
    '_createClass with a static method',
    `function A() {} _createClass(A, null, [{ key: 'go', value: function go() { return changed(); } }]);
      exports.run = () => A.go();`,
    'exact',
  ],
  [
    '_createClass with a getter',
    `function A() {} _createClass(A, [{ key: 'go', get: function () { return changed(); } }]);
      exports.run = () => new A().go;`,
    'exact',
  ],
  [
    '_inheritsLoose',
    `function B() {} B.prototype.go = function () { return changed(); };
      function A() {} _inheritsLoose(A, B); exports.run = () => new A().go();`,
    'exact',
  ],
  [
    '__extends of TypeScript',
    `function B() {} B.prototype.go = function () { return changed(); };
      var A = (function (_super) { __extends(A, _super); function A() {} return A; })(B);
      exports.run = () => new A().go();`,
    'exact',
  ],
  ['_extends', 'const a = _extends({}, { go: changed }); exports.run = () => a.go();', 'exact'],
  [
    'Object.defineProperties',
    'Object.defineProperties(exports, { run: { value: changed } });',
    'exact',
  ],
  [
    'Object.defineProperty with a method for the getter',
    "Object.defineProperty(exports, 'run', { get() { return changed; } });",
    'exact',
  ],
  [
    'Reflect.defineProperty',
    "Reflect.defineProperty(exports, 'run', { value: changed });",
    'exact',
  ],
  ['Object.assign to exports', 'Object.assign(exports, { run: () => changed() });', 'exact'],
  [
    'Object.assign with a spread',
    'const t = { run: () => changed() }; Object.assign(exports, { ...t, other: 1 });',
    'exact',
  ],
  [
    'Object.setPrototypeOf',
    'const a = {}; Object.setPrototypeOf(a, { go: changed }); exports.run = () => a.go();',
    'exact',
  ],
];

const MODULES: readonly Program[] = [
  [
    'a member that is written with the export',
    '(module.exports = {}).run = () => changed();',
    'exact',
  ],
  ['a chain of exports', 'exports.other = exports.run = () => changed();', 'exact'],
  ['an export that may exist', 'exports.run || (exports.run = () => changed());', 'exact'],
  ['an export behind a test', 'globalThis.a && (exports.run = () => changed());', 'exact'],
  [
    'an export in a choice',
    'globalThis.a ? (exports.run = changed) : (exports.run = String);',
    'exact',
  ],
  ['exports in one statement', 'exports.a = 1, exports.run = () => changed();', 'exact'],
  [
    'an export in a try block',
    'try { exports.run = () => changed(); } finally { exports.a = 1; }',
    'exact',
  ],
  [
    'an export in a catch block',
    'try { none(); } catch { exports.run = () => changed(); }',
    'exact',
  ],
  [
    'an export in a switch',
    'switch (process.platform) { default: exports.run = () => changed(); }',
    'exact',
  ],
  [
    'a universal module that is set up twice',
    '(function (root, make) { make(root.sample = {}); make(exports); })(globalThis, function (out) { out.run = () => changed(); });',
    'exact',
  ],
  [
    'a function that runs at once with a name for the exports',
    '(function (out) { out.run = () => changed(); })(typeof exports === "undefined" ? {} : exports);',
    'exact',
  ],
  [
    'a namespace of an old compiler',
    'var N; (function (N) { N.go = changed; })(N || (N = {})); exports.run = () => N.go();',
    'exact',
  ],
  [
    'a generator that runs at once',
    'const a = (function* () { yield changed; })(); exports.run = () => a.next().value();',
    'exact',
  ],
];

const GROUPS = { values: VALUES, keys: KEYS, this: THIS, helpers: HELPERS, modules: MODULES };

describe.each(Object.entries(GROUPS))('programs about %s', (_, programs) => {
  it.each(programs)('%s', (_what, code, reach) => {
    const [site] = sitesFor({ 'index.js': CHANGED + code }, [use('sample.run')]);
    expect(site?.reach).toBe(reach);
  });
});

const ES_MODULES: readonly Program[] = [
  ['a class without a name', 'export default class { go() { return changed(); } }', 'exact'],
  ['a function without a name', 'export default function () { return { go: changed }; }', 'exact'],
  ['an object', 'export default { go: changed };', 'exact'],
];

describe('default exports', () => {
  it.each(ES_MODULES)('%s', (_, code, reach) => {
    const by = imported('sample.default', { memberOnValue: 'go' });
    const [site] = sitesFor({ 'index.js': CHANGED + code }, [by], { type: 'module' });
    expect(site?.reach).toBe(reach);
  });
});
