import { describe, expect, it } from 'vitest';
import { crudeReach } from '../../bench/baseline/graph.ts';
import { unitAt, wrappersIn } from '../../bench/t2/places.ts';
import { compareReality, type Ran } from '../../bench/t2/reality.ts';
import { realityResults, realitySummary } from '../../bench/t2/report.ts';
import type { CodeGraph, Edge, Unit, Use } from '../../src/core/model.ts';
import type { UnitKind, UnreadableCause } from '../../src/core/result.ts';
import { pack } from '../fixtures-pack.ts';

const options = { now: () => 0, budgetMs: 1000 };

/** The range of a piece of text, as V8 or the parser would give it. */
function rangeOf(text: string, piece: string): { readonly start: number; readonly end: number } {
  const start = text.indexOf(piece);
  if (start === -1 || text.indexOf(piece, start + 1) !== -1) throw new Error(`where is ${piece}`);
  return { start, end: start + piece.length };
}

function unitOf(text: string, name: string, piece: string, kind: UnitKind = 'function'): Unit {
  const place = { package: 'sample@1.0.0', file: 'index.js', line: 1 };
  const id = `index.js#${name}`;
  return { ...place, key: `sample@1.0.0/${id}`, id, label: name, kind, ...rangeOf(text, piece) };
}

describe('mapping ranges of V8 to units', () => {
  const text = `class A { static async run(a) { return a; } get size() { return 1; } }
exports.go = (x) => { return (y) => { return y; }; };
exports.last = (p) => (q) => p + q;`;
  const run = unitOf(text, 'A.run', '(a) { return a; }');
  const size = unitOf(text, 'A.size', 'get size() { return 1; }');
  const go = unitOf(text, 'go', 'exports.go = (x) => { return (y) => { return y; }; };');
  const inner = unitOf(text, 'go>return', '(y) => { return y; }');
  const last = unitOf(text, 'last', '(p) => (q) => p + q');
  const units = [run, size, go, inner, last];
  const at = (piece: string): string | undefined =>
    unitAt(units, rangeOf(text, piece), text)?.label;

  it('finds a method whose unit starts at its parameters', () => {
    expect(at('async run(a) { return a; }')).toBe('A.run');
  });

  it('finds a unit that also holds the assignment around its function', () => {
    expect(at('(x) => { return (y) => { return y; }; }')).toBe('go');
  });

  it('finds equal ranges', () => {
    expect(at('get size() { return 1; }')).toBe('A.size');
    expect(at('(y) => { return y; }')).toBe('go>return');
  });

  it('never takes a function for the one around it, or for the one inside it', () => {
    expect(unitAt([last], rangeOf(text, '(q) => p + q'), text)).toBeNull();
    const nested = unitOf(text, 'last>return', '(q) => p + q');
    expect(unitAt([nested], rangeOf(text, '(p) => (q) => p + q'), text)).toBeNull();
    expect(unitAt([go], rangeOf(text, '(y) => { return y; }'), text)).toBeNull();
  });
});

describe('wrappers that are module-level code', () => {
  const pieces = (text: string): readonly string[] =>
    wrappersIn('index.js', text)
      .map(({ start, end }) => text.slice(start, end))
      .sort();

  it('knows a plain wrapper and both functions of a UMD file', () => {
    expect(pieces('(function () { var a = function () {}; })();')).toEqual([
      'function () { var a = function () {}; }',
    ]);
    expect(pieces('(function (r, f) { f(); })(this, function () { return 1; });')).toEqual([
      'function () { return 1; }',
      'function (r, f) { f(); }',
    ]);
    expect(pieces('(function () {}).call(this);')).toEqual(['function () {}']);
  });

  it('finds a wrapper inside a wrapper, and none inside an ordinary function', () => {
    expect(pieces('(() => { (() => 1)(); })();')).toHaveLength(2);
    expect(pieces('function later() { (() => 1)(); }')).toEqual([]);
    expect(pieces('list.map(function () {});')).toEqual([]);
  });

  it('gives nothing for a file that does not parse', () => {
    expect(wrappersIn('index.js', 'const = ;;; }')).toEqual([]);
  });
});

const NAMES = ['entry', 'table', 'onLoad', 'near', 'far', 'behind', 'toString', 'size', 'lost'];
const text = NAMES.map((name) => `function ${name}() { return '${name}'; }`).join('\n');
const sample = pack({ 'index.js': text, 'other.js': '', 'a.min.js': '' });
const unit = (name: string, kind: UnitKind = 'function'): Unit =>
  unitOf(text, name, `function ${name}() { return '${name}'; }`, kind);
const keyOf = (name: string): string => unit(name).key;
const edges = (...names: readonly string[]): readonly Edge[] =>
  names.map((name) => ({ to: keyOf(name), grade: 'exact' }));

const graphOf = (unreadable: ReadonlyMap<string, UnreadableCause> = new Map()): CodeGraph => ({
  units: new Map(
    NAMES.map((name) => [keyOf(name), unit(name, name === 'table' ? 'binding' : 'function')]),
  ),
  edges: new Map([
    [keyOf('entry'), edges('near')],
    [keyOf('table'), edges('onLoad', 'far')],
    [keyOf('far'), edges('behind')],
  ]),
  unreadable,
  enter: ({ name }) => edges(name),
});

const ran = (name: string, phase: Ran['phase'] = 'use', fields: Partial<Ran> = {}): Ran => {
  const { start, end } = unit(name);
  return { pack: sample, path: 'index.js', name, start, end, phase, ...fields };
};
const use: Use = {
  file: 'app.js',
  line: 1,
  column: 0,
  name: 'entry',
  use: 'call',
  specifier: 'sample',
  mode: 'require',
  members: ['entry'],
  memberOnValue: null,
};

const check = (functions: readonly Ran[], graph = graphOf()) =>
  compareReality(
    {
      complete: true,
      missing: [],
      analyze: () => {
        throw new Error('not asked');
      },
      buildGraph: () => graph,
      reachFrom: crudeReach,
      findUses: () => ({ uses: [], typeUses: [], unparsed: [] }),
      scan: null,
    },
    { packages: [sample], uses: [use], ran: functions },
    options,
  );
const causes = (functions: readonly Ran[], graph = graphOf()) =>
  check(functions, graph).row.misses.map((miss) => miss.cause);

describe('comparing what ran with what is reached', () => {
  it('counts hits, and reached functions of which many did not run', () => {
    const { row, onUse } = check([ran('entry'), ran('near'), ran('onLoad', 'load')]);
    expect(row).toEqual({
      package: 'sample',
      version: '1.0.0',
      executed: 3,
      reached: 5,
      hit: 3,
      misses: [],
    });
    expect(onUse).toEqual({ executed: 2, hit: 2 });
  });

  it('does not let module-level code explain what a call made run', () => {
    const { row, onUse } = check([ran('entry'), ran('far')]);
    expect(row.misses).toEqual([
      {
        unit: keyOf('far'),
        cause: 'no edge from code that ran',
        detail: `line 5, ran on use, known caller ${keyOf('table')}`,
      },
    ]);
    expect(onUse).toEqual({ executed: 2, hit: 1 });
  });

  it('sorts misses by their cause', () => {
    expect(causes([ran('far'), ran('behind')])[1]).toBe('behind another miss');
    expect(causes([ran('toString')])).toEqual(['called by the language']);
    expect(causes([ran('size', 'use', { name: 'get size' })])).toEqual(['accessor']);
    expect(causes([ran('lost')])).toEqual(['no edge leads here']);
    const graph = graphOf(new Map([[keyOf('entry'), 'computed_call']]));
    expect(causes([ran('entry'), ran('lost')], graph)).toEqual(['computed member']);
  });

  it('says when there is no unit that could be reached', () => {
    const nowhere = { start: 1, end: 3 };
    expect(causes([ran('lost', 'use', nowhere)])).toEqual(['no unit for this function']);
    expect(causes([ran('lost', 'use', { path: 'other.js' })])).toEqual(['file not loaded']);
    expect(causes([ran('lost', 'use', { path: 'a.min.js' })])).toEqual(['minified file']);
    expect(causes([ran('lost', 'use', { pack: null })])).toEqual(['package not in the graph']);
  });

  it.each([
    'function () { return a_1.b; }',
    'function get() { return _a["default"]; }',
    'get b() { return a.b; }',
    '() => a.b',
  ])('knows a getter that only passes on an export: %s', (code) => {
    const text = `list = [${code}];`;
    const fields = { pack: pack({ 'index.js': text }), start: 8, end: 8 + code.length };
    expect(causes([ran('lost', 'use', fields)])).toEqual(['getter that only passes on an export']);
  });

  it('leaves out wrappers that have no unit', () => {
    const wrapped = pack({ 'index.js': '(function () { return 1; })();' });
    const { row, wrappers } = check([
      ran('entry', 'load', { pack: wrapped, start: 1, end: 26, name: '' }),
    ]);
    expect([row.executed, wrappers]).toEqual([0, 1]);
  });
});

describe('the report of the reality check', () => {
  it('adds up the packages and shows calls on their own', () => {
    const outcomes = [check([ran('entry'), ran('far')]), check([ran('onLoad', 'load')])];
    const results = realityResults({ date: '', machine: '', node: '' }, outcomes);
    expect(results).toMatchObject({
      recall: 0.6667,
      tightness: 0.3,
      byCalls: { executed: 2, hit: 1, recall: 0.5 },
    });
    const summary = realitySummary(results, outcomes);
    expect(summary).toContain('missed 1: no edge from code that ran');
    expect(summary).toContain('reality: recall 0.6667, tightness 0.3, 2 packages');
  });
});
