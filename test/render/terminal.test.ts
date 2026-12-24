import { describe, expect, it } from 'vitest';
import type { ChangedUnit, PackageResult } from '../../src/core/result.ts';
import { renderTerminal } from '../../src/render/terminal.ts';
import { crowded, reportOf, sample, several } from './samples.ts';

const show = (...results: readonly PackageResult[]): string =>
  renderTerminal(reportOf(results), { color: false });

const byExport = (result: PackageResult): PackageResult => ({
  ...result,
  callSites: result.callSites.map((site) => ({ ...site, file: '', line: 0, column: 0 })),
});

describe('renderTerminal', () => {
  it('shows call sites with their path', () => {
    expect(
      show(sample('may_reach')),
    ).toBe(`No certain path. 1 call site may reach code that changed.

immer 11.2.22 to 11.2.23

  src/store.ts:3
    enableMapSet > DraftMap.set (by name)
    body of DraftMap.set, dist/immer.mjs:1550

(by name): one step matched only by the name of a method, so the call may go somewhere else.

This check is incomplete: 1 function your code can reach makes calls we could not follow.

Read 1 file with 214 functions in the new version.
`);
  });

  it('lists changes and the exports that reach them when there is no repository', () => {
    const result = byExport(sample('reaches'));
    const callSites = result.callSites.map((site, index) =>
      index === 1 ? { ...site, reach: 'name' as const, reached: 2 } : site,
    );
    expect(show({ ...result, callSites })).toBe(`1 of 3 exports reaches code that changed.

picomatch 4.0.6 to 4.0.7

  body of parse, lib/parse.js:1181
    reached by picomatch and picomatch.isMatch (by name)

An export that reaches several changes is listed at one of them.

(by name): one step matched only by the name of a method, so the call may go somewhere else.

Read 6 files with 41 functions in the new version.
`);
  });

  it('names certain exports before those that are matched by name', () => {
    const result = byExport(sample('reaches'));
    const callSites = result.callSites.map((site, index) =>
      index === 0 ? { ...site, reach: 'name' as const } : site,
    );
    expect(show({ ...result, callSites })).toContain(
      'reached by picomatch.isMatch and picomatch (by name)',
    );
  });

  it('names a line once and counts what else a call reaches', () => {
    const result = sample('reaches');
    const [site] = result.callSites;
    if (site === undefined) throw new Error('no call site');
    const twice = [site, { ...site, column: site.column + 9 }];
    const lines = (reached: number): readonly string[] =>
      show({ ...result, callSites: twice.map((one) => ({ ...one, reached })) }).split('\n');
    expect(lines(2)[0]).toBe('2 of your 2 call sites reach code that changed.');
    expect(lines(2)[4]).toBe('  src/glob.ts:12');
    expect(lines(2)[6]).toBe('    body of parse, lib/parse.js:1181 and 1 more change');
    expect(lines(4)[6]).toBe('    body of parse, lib/parse.js:1181 and 3 more changes');
  });

  it('cuts a long list of changes', () => {
    const [unit] = sample('no_path').changed;
    const changed = Array.from({ length: 50 }, () => unit) as readonly ChangedUnit[];
    const text = show({ ...sample('no_path'), changed });
    expect(text.match(/value of VERSION/g)).toHaveLength(40);
    expect(text).toContain('10 more changes not shown here.');
  });

  it('describes a name that resolves to something else', () => {
    const [unit] = sample('no_path').changed;
    const of = (parts: Partial<ChangedUnit>): string => {
      const changed = [{ ...unit, ...parts }] as readonly ChangedUnit[];
      return show({ ...sample('no_path'), changed }).split('\n')[4] ?? '';
    };
    const kind = 'function';
    expect([
      of({ kind, changes: ['now_resolves'], names: ['Buffer'] }),
      of({ kind, changes: ['no_longer_resolves'], names: ['a', 'b'] }),
      of({ kind: 'load', changes: ['resolves_elsewhere'], names: [] }),
      of({ kind: 'load', changes: ['body'] }),
      of({ kind, changes: ['resolves_elsewhere'], names: ['locales/be.json'] }),
      of({ kind, changes: ['resolves_elsewhere'], names: ['VERSION'] }),
    ]).toEqual([
      '  in VERSION, Buffer is now defined, lodash.js:15',
      '  in VERSION, a and b are no longer defined, lodash.js:15',
      '  in code that runs on import, a name is different now, lodash.js:15',
      '  code that runs on import, lodash.js:15',
      '  in VERSION, locales/be.json is different now, lodash.js:15',
      '  VERSION is different now, lodash.js:15',
    ]);
  });

  it('has the same words for several packages as a comment has', () => {
    const text = renderTerminal(several, { color: false });
    expect(text).toContain(
      '2 packages where we found no path from your code to a change\n  lodash 4.18.0',
    );
    expect(text).toContain('3 packages not compared\n  eslint and @types/node: not imported');
  });

  it('writes one line for each kind of dependency change', () => {
    const [jws] = crowded.dependencies;
    const changes = [
      { toRange: null, toVersion: null },
      { toRange: '^3.2.2' },
      { toVersion: '3.2.2' },
      { fromRange: null, fromVersion: null, followed: false, note: null },
    ];
    const dependencies = changes.map((one) => ({
      ...jws,
      ...one,
    })) as PackageResult['dependencies'];
    expect(show({ ...sample('unchanged'), dependencies })).toContain(`
  It no longer depends on jws.
  Its dependency jws moved from 3.2.2 to 4.0.1. We compared its code too.
  Its dependency jws has a new range, ^3.2.2 to ^4.0.1. We compared its code too.
  It now depends on jws ^4.0.1. We did not compare its code.
`);
  });

  it('says how many lines of one kind were left out', () => {
    const [power] = crowded.powers;
    const powers = Array.from({ length: 8 }, () => power) as PackageResult['powers'];
    expect(show({ ...sample('unchanged'), powers })).toContain('3 more new powers not shown.');
  });

  it('names the first line of a report by its strongest result', () => {
    const [unread, quiet, same] = [sample('cannot_read'), sample('no_path'), sample('unchanged')];
    const open = { ...quiet, read: { ...quiet.read, unparsed: ['a.js'] } };
    const first = (...results: readonly PackageResult[]): string =>
      show(...results).split('\n')[0] ?? '';
    expect([
      first(unread, unread),
      first(unread, open),
      first(quiet, quiet, same),
      first(same, same),
      first(sample('may_reach'), sample('may_reach')),
    ]).toEqual([
      'We could not read any of the 2 packages.',
      'We could not read 1 of the 2 packages. Not everything could be followed, see below.',
      'No path found from your code to the 2 values that changed.',
      'The code you load is the same in both versions of all 2 packages.',
      'No certain path. 2 call sites may reach code that changed.',
    ]);
  });

  it('colors only when asked to', () => {
    const report = reportOf([sample('reaches')]);
    expect(renderTerminal(report, { color: true })).toContain('\u001b[1mpicomatch\u001b[22m');
    expect(renderTerminal(report, { color: false })).not.toContain('\u001b');
  });
});
