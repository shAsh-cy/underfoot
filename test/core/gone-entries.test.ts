import { describe, expect, it } from 'vitest';
import { analyze } from '../../src/core/analyze.ts';
import type { Consumer, PackageFiles } from '../../src/core/model.ts';
import type { PackageResult } from '../../src/core/result.ts';
import { pack } from '../fixtures-pack.ts';
import { finish } from './support.ts';

const BEFORE = pack({
  'index.js': "exports.v4 = require('./v4.js');",
  'v4.js': 'module.exports = function v4() { return 1; };',
});

const AFTER = pack(
  { 'index.js': 'exports.v4 = function v4() { return 1; };' },
  { version: '2.0.0', exports: './index.js' },
);

function compare(consumer: Consumer, after: PackageFiles = AFTER): PackageResult {
  const input = { before: BEFORE, after, consumer, dependencies: [], dependencyChanges: [] };
  return finish(analyze(input, { now: () => 0, budgetMs: 1000 }));
}

const inFile = (text: string): Consumer => ({
  kind: 'files',
  files: [{ path: 'app.js', text }],
  aliases: [],
});

const DEEP = "const v4 = require('sample/v4');\nv4();";

describe('an import of a file that the new version does not have', () => {
  it('is a broken import, and not a package that cannot be read', () => {
    const result = compare(inFile(DEEP));
    expect([result.kind, result.reason]).toEqual(['broken_import', null]);
    expect(result.surface).toMatchObject([{ specifier: 'sample/v4', before: 'v4.js' }]);
    expect(result.callSites.map(({ line, reach }) => [line, reach])).toContainEqual([
      2,
      'unresolved',
    ]);
  });

  it('is a broken import beside an import that still works', () => {
    const result = compare(inFile(`${DEEP}\nrequire('sample').v4();`));
    expect(result.kind).toBe('broken_import');
    expect(result.surface).toHaveLength(1);
  });

  it('is not said about a package without code of a user', () => {
    const empty = pack({ 'other.js': '' }, { version: '2.0.0' });
    const result = compare({ kind: 'exports', mode: 'require' }, empty);
    expect([result.kind, result.reason]).toEqual(['cannot_read', 'no_entry']);
  });
});
