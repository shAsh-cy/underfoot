import { describe, expect, it, vi } from 'vitest';
import type { Reach } from '../../src/core/result.ts';
import { sitesFor, use } from './support.ts';

vi.mock('../../src/core/consumer.ts', () => import('./uses.ts'));

type Row = readonly [what: string, path: string, index: string, other: string, reach: Reach];

const GO = "exports.go = function () { return 'OLD'; };";
const RUN = "exports.run = function () { return 'OLD'; };";
const KEEPS = 'function make(a) { return function () { return a(); }; }';
const KEEPS_IN = 'function make(a) { return { run: function () { return a(); } }; }';
const MADE = "module.exports = make(function () { return 'OLD'; });";

/** CommonJS modules whose export is what a call gives. The call can keep what it was given. */
const FACTORIES: readonly Row[] = [
  [
    'a function',
    'sample',
    `module.exports = make(); function make() { return function () { return require('./a.js').go(); }; }`,
    GO,
    'exact',
  ],
  [
    'a function that keeps another',
    'sample',
    `module.exports = make(require('./a.js').go); ${KEEPS}`,
    GO,
    'exact',
  ],
  [
    'a function that keeps a module',
    'sample',
    `module.exports = make(require('./a.js')); function make(a) { return function () { return a.go(); }; }`,
    GO,
    'name',
  ],
  [
    'an object that keeps a function',
    'sample.run',
    `module.exports = make(require('./a.js').go); ${KEEPS_IN}`,
    GO,
    'name',
  ],
  [
    'the same through a variable',
    'sample.run',
    `var t = make(require('./a.js').go); module.exports = t; ${KEEPS_IN}`,
    GO,
    'name',
  ],
  [
    'a function of another file',
    'sample',
    "module.exports = require('./a.js');",
    `${MADE} ${KEEPS}`,
    'exact',
  ],
  [
    'an object of another file',
    'sample.run',
    "module.exports = require('./a.js');",
    `${MADE} ${KEEPS_IN}`,
    'name',
  ],
  [
    'a function used inside',
    'sample.run',
    "var a = require('./a.js'); exports.run = function () { return a(); };",
    `${MADE} ${KEEPS}`,
    'exact',
  ],
  [
    'an object used inside',
    'sample.run',
    "var a = require('./a.js'); exports.run = function () { return a.run(); };",
    `${MADE} ${KEEPS_IN}`,
    'name',
  ],
  [
    'an instance',
    'sample.run',
    "module.exports = new Low(require('./a.js').go); function Low(a) { this.a = a; } Low.prototype.run = function () { return this.a(); };",
    GO,
    'name',
  ],
  [
    'a chain',
    'sample.run',
    `module.exports = start().add(require('./a.js').go); function start() { var kept; return { add: function (a) { kept = a; return this; }, run: function () { return kept(); } }; }`,
    GO,
    'name',
  ],
  [
    'Object.freeze',
    'sample.run',
    "module.exports = Object.freeze(require('./a.js'));",
    RUN,
    'exact',
  ],
  [
    'Object.freeze, another member',
    'sample.stop',
    "module.exports = Object.freeze({ run: require('./a.js').run, stop: String });",
    RUN,
    'none',
  ],
  [
    'another package',
    'sample',
    "module.exports = require('other')(require('./a.js').go);",
    GO,
    'exact',
  ],
  [
    'another package, with a whole module',
    'sample',
    "module.exports = require('other')(require('./a.js'));",
    GO,
    'name',
  ],
  [
    'another package, a member',
    'sample.run',
    "module.exports = require('other')(require('./a.js'));",
    RUN,
    'name',
  ],
  [
    'a new object of another package',
    'sample.go',
    "var Other = require('other'); module.exports = new Other(require('./a.js'));",
    GO,
    'name',
  ],
  [
    'util.deprecate',
    'sample',
    "module.exports = require('util').deprecate(require('./a.js').go, 'x');",
    GO,
    'exact',
  ],
  ['a Proxy', 'sample.run', "module.exports = new Proxy(require('./a.js'), {});", RUN, 'exact'],
  [
    'a Proxy with a handler',
    'sample.run',
    "module.exports = new Proxy({}, { get: function (t, name) { return require('./a.js')[name]; } });",
    RUN,
    'name',
  ],
];

/** `bind` holds its arguments for later. */
const BOUND: readonly Row[] = [
  [
    'a function',
    'sample.run',
    "exports.run = low.bind(null, function () { return 'OLD'; }); function low(a) { return a(); }",
    '',
    'exact',
  ],
  [
    'a text',
    'sample.run',
    "exports.run = low.bind(null, 'OLD'); function low(a) { return a; }",
    '',
    'exact',
  ],
  [
    'a variable',
    'sample.run',
    "var b = 'OLD'; exports.run = low.bind(null, b); function low(a) { return a; }",
    '',
    'exact',
  ],
  [
    'an object as this',
    'sample.run',
    `exports.run = low.bind({ go: require('./a.js').go }); function low() { return this.go(); }`,
    GO,
    'exact',
  ],
  [
    'the whole export',
    'sample',
    "module.exports = low.bind(null, 'OLD'); function low(a) { return a; }",
    '',
    'exact',
  ],
  [
    'a method and its object',
    'sample.run',
    "var a = { go: function () { return 'OLD'; }, stop: String }; exports.run = a.go.bind(a);",
    '',
    'exact',
  ],
  [
    'a method and its object, another method',
    'sample.run',
    "var a = { go: function () { return 'OLD'; }, stop: function () { return 1; } }; exports.run = a.stop.bind(a);",
    '',
    'none',
  ],
];

const reach = ([, path, index, other]: Row): Reach | undefined =>
  sitesFor({ 'index.js': index, 'a.js': other }, [use(path)])[0]?.reach;

describe('exports that a call makes', () => {
  it.each(FACTORIES)('%s', (...row) => expect(reach(row)).toBe(row[4]));
});

describe('bind', () => {
  it.each(BOUND)('%s', (...row) => expect(reach(row)).toBe(row[4]));
});

/** Ways to add an export that name the export in another place than the code. */
const NAMED: readonly Row[] = [
  [
    '__defineGetter__',
    'sample.run',
    "exports.__defineGetter__('run', function () { return require('./a.js').run; });",
    RUN,
    'exact',
  ],
  [
    'defineProperties',
    'sample.run',
    "Object.defineProperties(exports, { run: { get: function () { return require('./a.js').run; } } });",
    RUN,
    'exact',
  ],
  [
    'a function of another file',
    'sample.run',
    "require('./a.js')(exports);",
    "module.exports = function (out) { out.run = function () { return 'OLD'; }; };",
    'name',
  ],
  [
    'a mixin of another package',
    'sample.run',
    "require('mixin')(exports, require('./a.js'));",
    RUN,
    'name',
  ],
  [
    'a list of names',
    'sample.run',
    "['run'].forEach(function (name) { exports[name] = function () { return require('./a.js').go(name); }; });",
    GO,
    'exact',
  ],
  [
    'require under another name',
    'sample.run',
    "(function (load, out) { var a = load('./a.js'); out.run = function () { return a.go(); }; })(require, exports);",
    GO,
    'exact',
  ],
  [
    'this at the top',
    'sample.run',
    "(function () { this.run = function () { return require('./a.js').go(); }; }).call(exports);",
    GO,
    'exact',
  ],
];

describe('names of exports', () => {
  it.each(NAMED)('%s', (...row) => expect(reach(row)).toBe(row[4]));
});
