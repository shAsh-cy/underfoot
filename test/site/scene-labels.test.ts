import { describe, expect, it } from 'vitest';
import { fileLabel, measure, shorten, shortenAll } from '../../site/scene/labels.ts';
import { buildStructure } from '../../site/scene/structure.ts';
import { load } from './scene-mounted.ts';

describe('labels', () => {
  it('keeps the line number and the brackets', () => {
    expect(shorten('PaymentMethodSelector0.tsx:100', 14)).toBe('Paymen…or0:100');
    expect(shorten('createTransformerWithOptions0()', 14)).toBe('createT…ons0()');
    expect(shorten('glob.ts:12', 14)).toBe('glob.ts:12');
  });

  it('drops the extension before it cuts a name', () => {
    expect(shorten('search.ts:33', 10)).toBe('search:33');
    expect([12, 8, 6].map((room) => shorten('2 more steps', room))).toEqual([
      '2 more steps',
      '2 steps',
      '+2',
    ]);
    expect(shorten('12 steps', 7)).toBe('+12');
    expect(
      shortenAll([
        ['code.ts:2', 8],
        ['code.ts:3', 9],
        ['highlight.js', 12],
      ]),
    ).toEqual(['code:2', 'code:3', 'highlight.js']);
  });

  it('never splits a character and never grows', () => {
    const family = `${'\u{1f468}\u200d\u{1f469}\u200d\u{1f467}'.repeat(4)}()`;
    for (let room = 1; room < 24; room += 1) {
      const label = shorten(family, room);
      expect(label.isWellFormed()).toBe(true);
      expect(measure(label)).toBeLessThanOrEqual(room);
    }
  });

  it('names the folder when a file is an index', () => {
    expect(fileLabel('packages/web/index.tsx', 4)).toBe('web/index.tsx:4');
    expect(fileLabel('src/glob.ts', 12)).toBe('glob.ts:12');
  });
});

describe('names on blocks', () => {
  const reaching = load('reaches');

  it('writes the name of each export on its own block, and never speaks of the code of a reader', () => {
    const callSites = reaching.callSites.map((site) => ({ ...site, file: '', line: 0 }));
    const { blocks } = buildStructure({ ...reaching, callSites }, { maxFiles: 5, maxTowers: 3 });
    const top = blocks.filter(({ kind }) => kind === 'file');
    expect(top.map(({ title }) => title).toSorted()).toEqual(
      callSites.map(({ name }) => `${name}, an export`).toSorted(),
    );
    expect(JSON.stringify(blocks)).not.toContain('your code');
  });

  it('counts on the only red block what a call reaches beside it', () => {
    const [unit] = reaching.changed;
    if (unit === undefined) throw new Error('nothing changed');
    const changed = ['a()', 'b()', 'c()'].map((label) => ({ ...unit, id: label, label }));
    const callSites = reaching.callSites.map((site) =>
      site.changed === null ? site : { ...site, reached: 2 },
    );
    const { blocks, description } = buildStructure(
      { ...reaching, changed, callSites },
      { maxFiles: 5, maxTowers: 3 },
    );
    const red = blocks.filter(({ kind }) => kind === 'changed');
    expect(red.map(({ label, note }) => `${label} ${note}`)).toEqual(['a() and 1 more']);
    expect(description).toContain('with 1 more change not drawn');
  });
});
