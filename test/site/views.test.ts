import { describe, expect, it } from 'vitest';
import { DETAIL, PATHS, REPORT } from '../../site/copy.ts';
import { callList, inReadingOrder, pathNames, shortWay, standsOn } from '../../site/views/calls.ts';
import { codeView, foldLines } from '../../site/views/code.ts';
import { h, listed, named, rich, visible } from '../../site/views/node.ts';
import { panelViews, reviewItems } from '../../site/views/review.ts';
import type { ExcerptLine } from '../../src/core/model.ts';
import { resultOf, siteOf, textOf } from './fixtures.ts';

const reaches = resultOf('reaches');
const lines = (count: number, changed: readonly number[]): readonly ExcerptLine[] =>
  Array.from({ length: count }, (_, index) => ({
    number: index + 1,
    text: `  line ${index + 1}`,
    changed: changed.includes(index + 1),
  }));

describe('text from packages', () => {
  it('stays text, and shows characters that would hide or turn it', () => {
    expect(visible('a\u202eb\u0000')).toBe('a\\u{202e}b\\u{0}');
    expect(named('a`b')).toBe("`a'b`");
    expect(rich('run `a<b>` now').map(textOf)).toEqual(['run ', 'a<b>', ' now']);
  });

  it('leaves out attributes that are false, and writes true as an empty one', () => {
    expect(h('p', { hidden: true, id: null, title: false, tabindex: 0 }).attributes).toEqual({
      hidden: '',
      tabindex: '0',
    });
  });

  it('counts the end of a long list, but never replaces one name by "1 more"', () => {
    expect(listed(['a'])).toBe('a');
    expect(listed(['a', 'b'])).toBe('a and b');
    expect(listed(['a', 'b', 'c', 'd'])).toBe('a, b, c and d');
    expect(listed(['a', 'b', 'c', 'd', 'e'])).toBe('a, b, c and 2 more');
  });

  it('says fewer names when they are long, and always the first one', () => {
    const long = (letter: string): string => letter.repeat(30);
    expect(listed([long('a')])).toBe(long('a'));
    expect(listed([long('a'), long('b'), 'c'])).toBe(`${long('a')} and 2 more`);
    expect(listed(['a', 'b', long('c'), long('d')])).toBe(`a, b, ${long('c')} and 1 more`);
  });
});

describe('list of call sites', () => {
  it('starts with calls that reach a change', () => {
    const order = inReadingOrder(reaches).map((site) => site.reach);
    expect(order).toEqual(['exact', 'exact', 'none']);
  });

  it('gives the whole way in names, and leaves out a function without one', () => {
    const [first] = inReadingOrder(reaches);
    if (first === undefined) throw new Error('no call');
    const names = pathNames(reaches, first);
    expect(names.at(-1)).toBe('parse()');
    expect(names).not.toContain('exports');
  });

  it('names the package when the way leaves the first one', () => {
    const result = resultOf('reaches-dependency');
    const [first] = inReadingOrder(result);
    if (first === undefined) throw new Error('no call');
    expect(pathNames(result, first).join(' ')).toMatch(/ in jws/);
  });

  it('counts the middle of a long way', () => {
    const names = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
    expect(shortWay(names)).toEqual(['a', 'b', '3 more steps', 'f', 'g', 'h']);
    expect(shortWay(names.slice(0, 6))).toEqual(names.slice(0, 6));
  });

  it('tells how sure each path is', () => {
    const site = siteOf(reaches, 0);
    expect(standsOn(reaches, { ...site, reached: 3 })).toBe('stands on `parse()` and 2 more');
    expect(standsOn(reaches, { ...site, reach: 'name' })).toContain(PATHS.mayReach);
    expect(standsOn(reaches, { ...site, changed: null, reach: 'unresolved' })).toBe(
      PATHS.unresolved,
    );
    expect(textOf(callList(reaches))).toContain(PATHS.none);
  });

  it('says that an import is gone, and that code is the same, where that is the answer', () => {
    const broken = resultOf('broken_import');
    const [text, same] = [broken, resultOf('unchanged')].map((one) => textOf(callList(one)));
    expect(text).toContain('uses an import that is gone in 9.0.0');
    expect(text).not.toContain(PATHS.unresolved);
    expect(same).toContain(PATHS.same);
    expect(same).not.toContain(PATHS.none);
    const panel = panelViews(broken, siteOf(broken, 0), new Map()).map(textOf).join('');
    expect(panel).toBe(DETAIL.goneDefault('lru-cache 9.0.0'));
  });

  it('keeps all but the first ten of a long list closed', () => {
    const [open, closed] = callList(resultOf('reaches-large')).children;
    const itemsOf = (view: typeof open): number =>
      JSON.stringify(view).split('"tag":"li"').length - 1;
    expect([itemsOf(open), itemsOf(closed)]).toEqual([10, 24]);
    expect(closed).toMatchObject({ tag: 'details' });
    expect(closed === undefined ? '' : textOf(closed)).toContain(PATHS.more(24));
  });
});

describe('open call site', () => {
  it('has a button for each call, bound to its panel', () => {
    const items = reviewItems(reaches);
    const [button, panel] = items[0]?.children ?? [];
    expect(items).toHaveLength(3);
    expect(button).toMatchObject({ attributes: { 'aria-expanded': 'false' } });
    expect(panel).toMatchObject({ attributes: { hidden: '' } });
    if (typeof button !== 'object' || typeof panel !== 'object') throw new Error('no item');
    expect(button.attributes['aria-controls']).toBe(panel.attributes.id);
  });

  it('shows the way down and a sentence for every state of the code', () => {
    const site = siteOf(reaches, 0);
    const text = (codes: Parameters<typeof panelViews>[2], one = site): string =>
      panelViews(reaches, one, codes).map(textOf).join('|');
    expect(text(new Map())).toMatch(/^The way down\|.*parse\(\)/);
    expect(text(new Map([[0, { status: 'loading' }]]))).toContain(REPORT.code.loading);
    expect(text(new Map([[0, { status: 'failed', text: 'no answer' }]]))).toContain('no answer');
    expect(text(new Map([[0, { status: 'shown', excerpt: null }]]))).toContain(REPORT.code.missing);
    const excerpt = { before: lines(3, [2]), after: lines(3, [2]) };
    expect(text(new Map([[0, { status: 'shown', excerpt }]]))).toMatch(
      /Before, 4\.0\.6, [\s\S]*\|After, 4\.0\.7, /,
    );
    expect(text(new Map(), { ...site, changed: null, path: [] })).toBe(REPORT.code.nothing);
  });

  it('explains a change that the text does not show', () => {
    const [unit] = reaches.changed;
    if (unit === undefined) throw new Error('nothing changed');
    const result = { ...reaches, changed: [{ ...unit, names: ['constants'] }] };
    const codes = new Map([
      [0, { status: 'shown', excerpt: { before: lines(1, []), after: lines(1, []) } } as const],
    ]);
    const text = panelViews(result, siteOf(result, 0), codes).map(textOf).join('|');
    expect(text).toContain('constants now means something else.');
  });
});

describe('code', () => {
  it('keeps three lines around a change and counts the rest', () => {
    const pieces = foldLines(lines(30, [10, 20]));
    const shown = pieces.map((one) => (one.kind === 'fold' ? `(${one.count})` : one.line.number));
    expect(shown).toEqual([7, 8, 9, 10, 11, 12, 13, '(3)', 17, 18, 19, 20, 21, 22, 23]);
  });

  it('shows the start when no line changed, and never thousands of lines', () => {
    expect(foldLines(lines(50, []))).toHaveLength(6);
    const all = Array.from({ length: 5000 }, (_, index) => index + 1);
    expect(foldLines(lines(5000, all))).toHaveLength(400);
    expect(foldLines([])).toEqual([]);
  });

  it('marks a changed line for the eye and for a screen reader', () => {
    const view = codeView(lines(2, [2]), 'added', 'After');
    expect(textOf(view)).toBe('After1 line 1\n2+line 2\n');
    const text = JSON.stringify(view);
    expect(text).toContain('"ins"');
    expect(text).not.toContain('"del"');
  });
});
