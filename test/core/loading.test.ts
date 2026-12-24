import { describe, expect, it, vi } from 'vitest';
import type { Manifest } from '../../src/core/model.ts';
import type { PackageResult } from '../../src/core/result.ts';
import { pack } from '../fixtures-pack.ts';
import { changedIds, compareExports, compareFor, type Files, imported, use } from './support.ts';

vi.mock('../../src/core/consumer.ts', () => import('./uses.ts'));

const RUN = 'export const run = () => 1;';
const ES_MODULE = { type: 'module' } as const;

const compare = (
  before: Files,
  after: Files,
  fields: Partial<Manifest> = ES_MODULE,
): PackageResult =>
  compareFor(
    [fields.type === 'module' ? imported('sample.run') : use('sample.run')],
    pack(before, fields),
    pack(after, { ...fields, version: '1.0.1' }),
  );

/** What an import of the package reaches, apart from what the call does. */
const importReach = (result: PackageResult): string =>
  result.callSites.find((site) => site.use === 'import')?.reach ?? 'absent';

describe('statements that run while a module loads', () => {
  it('are reached by an import when one of them is new', () => {
    const result = compare({ 'index.js': RUN }, { 'index.js': `${RUN}\nglobalThis.a = 1;` });
    expect(result.changed).toMatchObject([{ id: 'index.js#(load)', changes: ['body'] }]);
    expect(result.changed[0]?.after.line).toBe(2);
    expect(importReach(result)).toBe('exact');
  });

  it('are reached by an import when one of them is gone', () => {
    const result = compare(
      { 'index.js': `${RUN}\nglobalThis.a = 1;\nglobalThis.b = 1;` },
      { 'index.js': `${RUN}\nglobalThis.b = 1;` },
    );
    expect(result.changed).toMatchObject([{ id: 'index.js#(load)', before: { line: 2 } }]);
    expect(importReach(result)).toBe('exact');
  });

  it('are the same when they only have another place', () => {
    const start = `import './more.js';\n${RUN}`;
    const one = 'globalThis.a = 1;';
    const result = compare(
      { 'index.js': `${start}\n${one}`, 'more.js': '' },
      { 'index.js': start, 'more.js': one },
    );
    expect(changedIds(result)).toEqual([]);
  });

  it('count for the module that brings a new file in', () => {
    const before = { 'index.js': `import './mid.js';\n${RUN}`, 'mid.js': 'export const a = 1;' };
    const mid = { 'mid.js': "import './new.js';\nexport const a = 1;" };
    const result = compare(before, { ...before, ...mid, 'new.js': 'globalThis.a = 1;' });
    expect(changedIds(result)).toEqual(['mid.js#(load)']);
    expect(importReach(result)).toBe('exact');
  });

  it('count for the module that brought in a file that is gone', () => {
    const after = { 'index.js': `import './mid.js';\n${RUN}`, 'mid.js': 'export const a = 1;' };
    const mid = { 'mid.js': "import './old.js';\nexport const a = 1;" };
    const result = compare({ ...after, ...mid, 'old.js': 'globalThis.a = 1;' }, after);
    expect(changedIds(result)).toEqual(['mid.js#(load)']);
  });

  it('do not count when a new file does nothing outside of itself', () => {
    const quiet = { 'new.js': 'export const list = [];\nlist.push(1);' };
    const added = { 'index.js': `export { list } from './new.js';\n${RUN}`, ...quiet };
    expect(changedIds(compare({ 'index.js': RUN }, added))).toEqual([]);
  });

  describe('of a file that both versions have and only one loads', () => {
    const run = (first: string): Files => ({ 'index.js': `${first}\n${RUN}` });
    const loud = { 'more.js': 'globalThis.a = 1;\nexport const b = 1;' };
    const probe = {
      'low.js': 'export const low = () => 1;',
      'more.js': "import { low } from './low.js';\nlow();\nexport const b = 1;",
    };

    it.each<readonly [string, Files, Files, readonly string[]]>([
      ['a new import', run(''), run("import './more.js';"), ['index.js#(load)']],
      ['an import that is gone', run("import './more.js';"), run(''), ['index.js#(load)']],
      ['a new name from it', run(''), run("export { b } from './more.js';"), ['index.js#(load)']],
    ])('count for %s when they write to a global', (_, before, after, changed) => {
      const result = compare({ ...before, ...loud }, { ...after, ...loud });
      expect(changedIds(result)).toEqual(changed);
      expect(importReach(result)).toBe('exact');
    });

    it('count for an import that is gone when they only call a function', () => {
      const result = compare({ ...run("import './more.js';"), ...probe }, { ...run(''), ...probe });
      expect(changedIds(result)).toEqual(['index.js#(load)']);
    });

    it('do not count for a new name when they only call a function', () => {
      const result = compare(
        { ...run(''), ...probe },
        { ...run("export { b } from './more.js';"), ...probe },
      );
      expect(changedIds(result)).toEqual([]);
    });

    it('do not count when another file loads it now', () => {
      const [first, second] = ["require('./more');", "require('./other');"];
      const end = 'exports.run = () => 1;';
      const more = { 'more.js': 'process.a = 1;' };
      const result = compare(
        { 'index.js': `${first}\n${second}\n${end}`, 'other.js': 'exports.a = 1;', ...more },
        { 'index.js': `${second}\n${end}`, 'other.js': `${first}\nexports.a = 1;`, ...more },
        {},
      );
      expect(changedIds(result)).toEqual([]);
    });
  });

  it.each([
    ['a function of another package', "import { start } from 'other';\nstart();"],
    [
      'a function of another package after require',
      "const { start } = require('other');\nstart();",
    ],
    ['a function of the host', "process.on('exit', () => {});"],
    ['an error', 'if (globalThis.old) throw new Error();'],
    ['a member that is taken away', 'delete globalThis.b;'],
    ['a call whose result is only looked at', 'process.exit().done;'],
  ])('count in a new file for %s', (_, text) => {
    const more = { 'low.js': 'export const b = {};', 'more.js': `${text}\nexport const c = 1;` };
    const after = { 'index.js': `export { c } from './more.js';\n${RUN}`, ...more };
    expect(changedIds(compare({ 'index.js': RUN, ...more }, after))).toEqual(['index.js#(load)']);
  });

  it('count when they call another function than before', () => {
    const file = (value: number): Files => ({
      'index.js': `import { start } from './start.js';\nstart();\n${RUN}`,
      'start.js': `export const start = () => { globalThis.a = ${value}; };`,
    });
    const result = compare(file(1), file(2));
    expect(changedIds(result)).toEqual(['start.js#start']);
    expect(importReach(result)).toBe('exact');
    expect(result.callSites.find(({ use }) => use === 'call')?.reach).toBe('none');
  });

  it('count when a name in them leads to other code', () => {
    const file = (name: string): Files => ({
      'index.js': `import { ${name} as start } from './start.js';\nstart();\n${RUN}`,
      'start.js': 'export const a = () => 1; export const b = () => { globalThis.a = 2; };',
    });
    const result = compare(file('a'), file('b'));
    expect(result.changed).toMatchObject([
      { id: 'index.js#(load)', changes: ['resolves_elsewhere'] },
    ]);
  });

  it('take a new variable into account that a call fills and nobody reads', () => {
    const result = compare(
      { 'index.js': RUN },
      { 'index.js': `import { start } from 'other';\nconst kept = start();\n${RUN}` },
    );
    expect(changedIds(result)).toEqual(['index.js#(load)']);
    expect(importReach(result)).toBe('exact');
  });

  it('are compared for CommonJS as well', () => {
    const run = 'exports.run = () => 1;';
    const result = compare(
      { 'index.js': `require('./old');\n${run}`, 'old.js': 'process.a = 1;' },
      { 'index.js': `require('./new');\n${run}`, 'new.js': 'process.a = 2;' },
      {},
    );
    expect(changedIds(result)).toEqual(['index.js#(load)']);
    expect(importReach(result)).toBe('exact');
  });
});

describe('a package without exports', () => {
  it('is reached by its import', () => {
    const code = "import other from 'other';\nglobalThis.now = () => OLD;";
    const versions = ['1', '2'].map((text) =>
      pack({ 'index.js': code.replace('OLD', text) }, ES_MODULE),
    );
    const [before, after] = versions;
    const result = compareExports(before ?? pack({}), after ?? pack({}), 'import');
    expect(result.kind).toBe('reaches');
    expect(importReach(result)).toBe('exact');
  });
});
