import { describe, expect, it } from 'vitest';
import { LIMIT, RESULT, SCENE } from '../../site/copy.ts';
import { callList, fullPlace } from '../../site/views/calls.ts';
import {
  canPull,
  isBadNews,
  nounOf,
  onlyCalls,
  tellsNoPath,
  versioned,
  whole,
  whoseCalls,
} from '../../site/views/facts.ts';
import { answerOf, limitsOf, openingOf } from '../../site/views/sentences.ts';
import { linesOf } from '../../site/views/words.ts';
import type { CallSite, PackageResult } from '../../src/core/result.ts';
import { resultOf, siteOf, textOf } from './fixtures.ts';

const reaches = resultOf('reaches');
/** The calls that a sentence names, and those that it only counts. */
const countedIn = (sentence: string): number =>
  (sentence.match(/`[^`]*:\d+`/g) ?? []).length +
  Number(/(\d+) more/.exec(sentence)?.[1] ?? 0) +
  (sentence.includes('eight others') ? 8 : 0);

describe('sentences', () => {
  it('names the change before the pull and the calls after it', () => {
    const shown = whole(reaches);
    expect(openingOf(shown)).toEqual({
      sentence: 'One function changed.',
      detail: '`parse()` changed in picomatch 4.0.7. Pull it out and see what stood on it.',
    });
    expect(answerOf(shown)).toEqual({
      sentence: 'Two of your three calls stood on it.',
      detail:
        '`glob.ts:12` and `lint.ts:7` can reach `parse()`. We found no path from `watch.ts:40`.',
      caveat: 'path',
    });
    expect([isBadNews(reaches, false), isBadNews(reaches, true)]).toEqual([false, true]);
  });

  it.each([
    ['may_reach', RESULT.mayReach(1), true],
    ['no_path', null, true],
    ['unchanged', RESULT.unchanged, false],
    ['broken_import', RESULT.brokenImport, false],
    ['cannot_read', RESULT.minified, false],
  ])('has a sentence and a detail for %s', (name, sentence, isPulled) => {
    const result = resultOf(name);
    const said = answerOf(whole(result));
    expect(said.sentence).toBe(sentence ?? RESULT.noPath(result.changed.length));
    expect(said.detail).not.toBe('');
    expect(canPull(result)).toBe(isPulled);
    if (!isPulled) expect(openingOf(whole(result))).toEqual(said);
  });

  it('says that no path is no proof wherever a call without a path is told', () => {
    const told = ['reaches', 'no_path', 'may_reach', 'unchanged', 'broken_import', 'cannot_read'];
    expect(told.filter((name) => tellsNoPath(resultOf(name)))).toEqual([
      'reaches',
      'no_path',
      'may_reach',
    ]);
  });

  it('speaks of every call, also of those that only may stand on the change', () => {
    const large = resultOf('reaches-large');
    const [first] = large.callSites;
    if (first === undefined) throw new Error('no call');
    const lost = { ...first, line: 900, reach: 'unresolved' as const, changed: null, reached: 0 };
    const { sentence, detail } = answerOf(
      whole({ ...large, callSites: [...large.callSites, lost] }),
    );
    expect(sentence).toBe(
      '21 of your 35 calls stood on three of them. Five more may stand on one.',
    );
    expect(detail.split(/(?<=\.) /).map(countedIn)).toEqual([21, 8, 1]);
  });

  it('names a few calls that only may stand on the change', () => {
    const callSites = reaches.callSites.map((site, index) =>
      index === 1 ? { ...site, reach: 'name' as const } : site,
    );
    expect(answerOf(whole({ ...reaches, callSites }))).toMatchObject({
      sentence: 'One of your three calls stood on it. One more may stand on it.',
      detail:
        '`glob.ts:12` can reach `parse()`. `lint.ts:7` may reach `parse()`. We found no path from `watch.ts:40`.',
    });
  });

  it('says how many of several changes the calls stood on', () => {
    const [unit] = reaches.changed;
    if (unit === undefined) throw new Error('nothing changed');
    const said = (reached: readonly number[], changes: number): string => {
      const callSites = reached.map((count, index) => ({
        ...siteOf(reaches, 0),
        line: index + 1,
        changed: 0,
        reached: count,
      }));
      const changed = Array.from({ length: changes }, () => unit);
      return answerOf(whole({ ...reaches, changed, callSites })).sentence.replace(/^.* on /, '');
    };
    expect(said([1], 1)).toBe('it.');
    expect(said([3], 3)).toBe('them.');
    expect(said([1, 1], 3)).toBe('one of them.');
    expect(said([2], 3)).toBe('two of them.');
    expect(said([2, 2], 3)).toBe('at least two of them.');
  });

  it('counts calls that lead to code we could not follow among those that may', () => {
    const may = resultOf('may_reach');
    const callSites = may.callSites.map((site) =>
      site.reach === 'none' ? { ...site, openEnds: 1 } : site,
    );
    expect(answerOf(whole({ ...may, callSites })).sentence).toBe(RESULT.mayReach(2));
  });

  it('never says that code runs, because a path is only read from the text', () => {
    const names = [
      'reaches',
      'reaches-large',
      'may_reach',
      'may_reach-open',
      'may_reach-no-caller',
    ];
    for (const result of names.map(resultOf)) {
      const { sentence, detail } = answerOf(whole(result));
      expect(`${sentence} ${detail} ${textOf(callList(result))}`).not.toMatch(/\bruns?\b/);
    }
    expect(SCENE.meaning).not.toMatch(/\bruns?\b|your/);
  });

  it('does not speak of the code of a reader who gave none', () => {
    for (const name of ['no_path', 'unchanged', 'reaches', 'may_reach', 'may_reach-no-caller']) {
      const result = resultOf(name);
      const callSites = result.callSites.map((site) => ({ ...site, file: '', line: 0 }));
      const { sentence, detail } = answerOf(whole({ ...result, callSites }));
      expect(`${sentence} ${detail}`).not.toMatch(/\byour?\b/i);
    }
  });

  it('has a link to the measured misses beside every answer that can miss something', () => {
    const linkOf = (name: string): string =>
      JSON.stringify(linesOf(answerOf(whole(resultOf(name))))).match(/evidence\/#\w+/)?.[0] ?? '';
    expect(['no_path', 'reaches', 'may_reach', 'may_reach-open'].map(linkOf)).toEqual(
      Array.from({ length: 4 }, () => 'evidence/#reality'),
    );
    expect(linkOf('unchanged')).toBe('evidence/#planted');
    expect(['broken_import', 'cannot_read'].map(linkOf)).toEqual(['', '']);
  });

  it('keeps the doubt about paths beside the line on what was not followed', () => {
    const quiet = resultOf('no_path');
    const said = answerOf(whole({ ...quiet, read: { ...quiet.read, unparsed: ['a.js'] } }));
    expect(said).toMatchObject({ detail: LIMIT.unparsed(1), caveat: 'path' });
  });

  it('does not count the calls of a shortened link as all calls of the reader', () => {
    const shown = { result: reaches, shortened: true, total: 9 };
    expect(whoseCalls(shown)).toBe('link');
    expect(answerOf(shown).sentence).toBe('Two of the three call sites in this link stood on it.');
  });

  it('counts an import line only when loading the package reaches a change', () => {
    const [first] = reaches.callSites;
    if (first === undefined) throw new Error('no call');
    const line = { ...first, line: 1, name: 'picomatch', use: 'import' as const };
    const quiet = { ...line, reach: 'none' as const, changed: null, path: [] };
    const withLine = (site: CallSite): PackageResult => ({
      ...reaches,
      callSites: [site, ...reaches.callSites],
    });
    expect(answerOf(whole(withLine(quiet))).sentence).toBe('Two of your three calls stood on it.');
    expect(onlyCalls(withLine(quiet)).callSites).toEqual(reaches.callSites);
    expect(answerOf(whole(withLine(line))).sentence).toBe(
      'Three of your four call sites stood on it.',
    );
  });

  it('shows the import line when only it runs code that we could not follow', () => {
    const open = resultOf('may_reach-open');
    const [first] = open.callSites;
    if (first === undefined) throw new Error('no call');
    const line = { ...first, use: 'import' as const, openEnds: 1 };
    const quiet = { ...first, openEnds: 0 };
    expect(onlyCalls({ ...open, callSites: [line, quiet] }).callSites).toEqual([line, quiet]);
    expect(onlyCalls({ ...open, callSites: [line, first] }).callSites).toEqual([first]);
  });

  it('says that a file could not be read when that is the reason', () => {
    const open = resultOf('may_reach-open');
    const callSites = open.callSites.map((site) => ({ ...site, openEnds: 0 }));
    const read = { ...open.read, unreadable: [], unparsed: ['lib/a.js'] };
    expect(answerOf(whole({ ...open, callSites, read })).sentence).toBe(RESULT.notRead(1));
  });

  it('says what could not be followed when there are no files and no path was found', () => {
    const open = resultOf('may_reach-open');
    const callSites = open.callSites.map((site) => ({ ...site, file: '', line: 0 }));
    const said = answerOf(whole({ ...open, kind: 'no_path', callSites }));
    expect(said.detail).toBe(limitsOf(open)[0]);
  });

  it('counts exports when there are no files', () => {
    const callSites = reaches.callSites.map((site) => ({ ...site, file: '', line: 0 }));
    const shown = whole({ ...reaches, callSites });
    expect(answerOf(shown).sentence).toBe('Two of its three exports stood on it.');
    expect(fullPlace(callSites[0] ?? siteOf(reaches, 0))).toBe(siteOf(reaches, 0).name);
  });

  it('says what was not followed before anything else about a quiet answer', () => {
    const quiet = resultOf('no_path');
    const unreadable = [
      { package: 'a@1.0.0', id: 'a.js#x', label: 'x()', cause: 'eval' as const, line: 1 },
    ];
    const result = { ...quiet, read: { ...quiet.read, unreadable, unparsed: ['a.js', 'b.js'] } };
    const [first, second] = limitsOf(result);
    expect(answerOf(whole(result)).detail).toBe(first);
    expect(first).toMatch(/^This check is incomplete: 1 function makes/);
    expect(second).toMatch(/2 files could not be parsed/);
  });

  it('names a removed default export and another reason than minified', () => {
    const broken = resultOf('broken_import');
    const surface = broken.surface.map((one) => ({ ...one, name: 'default' }));
    expect(answerOf(whole({ ...broken, surface })).detail).toContain('no longer has a default');
    expect(answerOf(whole({ ...broken, surface: [] })).detail).toContain('was not checked');
    const unread = { ...resultOf('cannot_read'), reason: 'wasm' as const };
    expect(answerOf(whole(unread)).sentence).toBe(RESULT.wasm);
  });

  it('calls a change by its kind, and a mixture by one word', () => {
    const [unit] = reaches.changed;
    if (unit === undefined) throw new Error('nothing changed');
    const value = { ...unit, kind: 'binding' as const };
    expect([nounOf([unit]), nounOf([value, value]), nounOf([unit, value]), nounOf([])]).toEqual([
      'function',
      'value',
      'place',
      'place',
    ]);
    expect(versioned('@a/b@1.0.0')).toBe('@a/b 1.0.0');
  });
});
