import { describe, expect, it } from 'vitest';
import type { CannotReadReason, PackageResult, UnitKind } from '../../src/core/result.ts';
import { resultSentence } from '../../src/render/sentence.ts';
import { crowded, sample } from './samples.ts';

const change = (name: string, parts: Partial<PackageResult>): string =>
  resultSentence({ ...sample(name), ...parts });

const units = (...kinds: readonly UnitKind[]): PackageResult['changed'] =>
  kinds.flatMap((kind) => sample('no_path').changed.map((unit) => ({ ...unit, kind })));

const withRead = (parts: Partial<PackageResult['read']>): Partial<PackageResult> => ({
  read: { ...sample('no_path').read, ...parts },
});

describe('resultSentence', () => {
  it.each([
    ['broken_import', 'You import a name that is gone in the new version.'],
    ['reaches', '2 of your 3 call sites reach code that changed.'],
    ['reaches-dependency', '1 of your 2 call sites reaches code that changed.'],
    ['may_reach', 'No certain path. 1 call site may reach code that changed.'],
    ['no_path', 'No path found from your code to the value that changed.'],
    ['unchanged', 'The code you load is the same in both versions.'],
  ])('%s', (name, expected) => {
    expect(resultSentence(sample(name))).toBe(expected);
  });

  it.each<readonly [readonly UnitKind[], string]>([
    [['function'], 'the function that changed.'],
    [['function', 'function'], 'the 2 functions that changed.'],
    [['binding', 'binding'], 'the 2 values that changed.'],
    [['function', 'binding', 'load'], 'the 3 places that changed.'],
    [['load'], 'the place that changed.'],
  ])('names %j', (kinds, end) => {
    expect(change('no_path', { changed: units(...kinds) })).toBe(
      `No path found from your code to ${end}`,
    );
  });

  it('counts names and call sites in the right number', () => {
    const gone = sample('broken_import').surface;
    expect(change('broken_import', { surface: [...gone, ...gone] })).toBe(
      'You import 2 names that are gone in the new version.',
    );
    const [site] = sample('reaches').callSites;
    const callSites = site === undefined ? [] : [site];
    expect(change('reaches', { callSites })).toBe('Your only call site reaches code that changed.');
    const loads = [...callSites, { ...site, use: 'import', changed: null, reach: 'none' }];
    expect(change('reaches', { callSites: loads as PackageResult['callSites'] })).toBe(
      'Your only call site reaches code that changed.',
    );
  });

  it('speaks of exports when there is no repository', () => {
    const at = (name: string) => ({
      callSites: sample(name).callSites.map((one) => ({ ...one, file: '' })),
    });
    expect(change('reaches', at('reaches'))).toBe('2 of 3 exports reach code that changed.');
    const [first] = at('reaches').callSites;
    expect(change('reaches', { callSites: first === undefined ? [] : [first] })).toBe(
      'The only export reaches code that changed.',
    );
    expect(change('may_reach', at('may_reach'))).toBe(
      'No certain path. 1 export may reach code that changed.',
    );
    expect(change('no_path', at('no_path'))).toBe(
      'No path found from any export to the value that changed.',
    );
    const open = withRead({ unreadable: sample('may_reach').read.unreadable });
    expect(change('no_path', { ...at('no_path'), ...open })).toContain(
      '1 function that can be reached makes calls we could not follow',
    );
  });

  it('never gives a bare no_path or unchanged when something was not followed', () => {
    const { unreadable } = sample('may_reach').read;
    const moved = crowded.dependencies.map((one) => ({ ...one, followed: false }));
    expect(change('unchanged', { dependencies: moved })).toBe(
      'The code you load is the same in both versions. This check is incomplete: jws and jwa also changed and were not compared.',
    );
    expect(change('no_path', withRead({ unreadable, unparsed: ['a.js', 'b.js'] }))).toBe(
      'No path found from your code to the value that changed. This check is incomplete: 1 function your code can reach makes calls we could not follow and 2 files could not be parsed.',
    );
    const lost = sample('no_path').callSites.map((one) => ({ ...one, reach: 'unresolved' }));
    expect(change('no_path', { callSites: lost as PackageResult['callSites'] })).toContain(
      '2 call sites could not be matched to code in the package.',
    );
  });

  it('does not count a dependency that is gone or did not move', () => {
    const [one] = crowded.dependencies;
    const dependencies = [
      { ...one, followed: false, toRange: null },
      { ...one, followed: false, toVersion: '3.2.2', toRange: '^3.2.2' },
    ] as PackageResult['dependencies'];
    expect(change('unchanged', { dependencies })).toBe(resultSentence(sample('unchanged')));
  });

  it.each<readonly [CannotReadReason | null, string | null, string]>([
    ['minified', 'a.js', 'a.js is minified'],
    ['minified', null, 'Its code is minified'],
    ['native', 'a.node', 'It runs native code, a.node'],
    ['native', null, 'It runs native code'],
    ['wasm', 'a.wasm', 'It runs WebAssembly, a.wasm'],
    ['wasm', null, 'It runs WebAssembly'],
    ['over_limit', '31 MB', 'It is over a size limit (31 MB)'],
    ['out_of_time', null, 'It took too long to read'],
    ['no_entry', './x', 'We did not find the file that your import loads (./x)'],
    ['not_parsed', 'a.js', 'a.js could not be parsed'],
    ['not_parsed', null, 'A file could not be parsed'],
    ['not_available', null, 'The download failed'],
    [null, null, 'The reason is not known'],
  ])('gives the reason %s %s', (reason, detail, expected) => {
    expect(change('cannot_read', { reason, detail })).toBe(
      `We could not read this package. ${expected}, so this upgrade was not checked.`,
    );
  });
});
