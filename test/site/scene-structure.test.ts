import { describe, expect, it } from 'vitest';
import type { Block, LayoutOptions, Structure } from '../../site/scene/contract.ts';
import { buildStructure } from '../../site/scene/structure.ts';
import type { CallSite, PackageResult } from '../../src/core/result.ts';
import { isOpenEnded } from '../../src/render/open.ts';
import { madeResults, recordedResults } from './scene-results.ts';

const WIDE: LayoutOptions = { maxFiles: 5, maxTowers: 3 };
const NARROW: LayoutOptions = { maxFiles: 3, maxTowers: 2 };

const results = [...recordedResults(), ...madeResults(300)];

interface Case {
  readonly name: string;
  readonly result: PackageResult;
  readonly options: LayoutOptions;
  readonly structure: Structure;
}

const cases: readonly Case[] = results.flatMap(([name, result]) =>
  [WIDE, NARROW].map((options) => ({
    name: `${name}, ${options.maxTowers} towers`,
    result,
    options,
    structure: buildStructure(result, options),
  })),
);

/** Runs a check on every case and lists the names of those that fail it. */
const failing = (check: (one: Case) => boolean): readonly string[] =>
  cases.filter((one) => !check(one)).map(({ name }) => name);

const byKey = ({ blocks }: Structure): ReadonlyMap<string, Block> =>
  new Map(blocks.map((block) => [block.key, block]));

/** Everything above the starting blocks, following what rests on what. */
function ancestors({ rests }: Structure, starts: readonly string[]): ReadonlySet<string> {
  const seen = new Set(starts);
  for (let size = -1; size !== seen.size; ) {
    size = seen.size;
    for (const [upper, lower] of rests) if (seen.has(lower)) seen.add(upper);
  }
  return seen;
}

describe('what can fall', () => {
  it('is loose exactly when it is a changed unit or stands on one', () => {
    const check = ({ structure }: Case): boolean => {
      const from = (kind: Block['kind']): readonly string[] =>
        structure.blocks.filter((block) => block.kind === kind).map(({ key }) => key);
      const gaps = from('gap');
      const above = ancestors(structure, [...from('changed'), ...gaps]);
      return structure.blocks.every(
        ({ key, loose }) => loose === (above.has(key) && !gaps.includes(key)),
      );
    };
    expect(failing(check)).toEqual([]);
  });

  it('never carries a fixed block on a loose one', () => {
    const check = ({ structure }: Case): boolean => {
      const blocks = byKey(structure);
      return structure.rests.every(
        ([upper, lower]) => blocks.get(upper)?.loose === true || blocks.get(lower)?.loose === false,
      );
    };
    expect(failing(check)).toEqual([]);
  });

  it('lets a file fall exactly when a call in it reaches a change or lost its import', () => {
    const check = ({ structure, result }: Case): boolean => {
      const removed = result.surface.filter(({ change }) => change === 'removed_export');
      const gone = new Set(removed.flatMap(({ uses }) => uses.map(({ file }) => file)));
      const breaks = result.kind === 'broken_import';
      const falls = (site: CallSite): boolean =>
        site.reach === 'exact' ||
        site.reach === 'name' ||
        isOpenEnded(result, site) ||
        (breaks && site.reach === 'unresolved' && gone.has(site.file));
      return structure.blocks
        .filter(({ kind, sites }) => kind === 'file' && sites.length > 0)
        .every(
          ({ loose, sites }) =>
            loose === sites.flatMap((site) => result.callSites[site] ?? []).some(falls),
        );
    };
    expect(failing(check)).toEqual([]);
  });

  it('leans only where a name matched or a trail went cold, and only above that link', () => {
    const check = ({ structure, result }: Case): boolean =>
      structure.blocks.every(
        ({ leans, loose, sites }) =>
          !leans ||
          (loose &&
            sites
              .flatMap((site) => result.callSites[site] ?? [])
              .some((site) => site.reach === 'name' || isOpenEnded(result, site))),
      );
    expect(failing(check)).toEqual([]);
  });
});

describe('the layout', () => {
  it('gives the same structure for the same result', () => {
    const check = ({ structure, result, options }: Case): boolean =>
      JSON.stringify(buildStructure(structuredClone(result), options)) ===
      JSON.stringify(structure);
    expect(failing(check)).toEqual([]);
  });

  it('stays within the limits for blocks, files and towers', () => {
    const check = ({ structure, options }: Case): boolean => {
      const { blocks, rests } = structure;
      const upper = new Set(rests.map(([key]) => key));
      const isBase = (key: string): boolean =>
        blocks.some((block) => block.key === key && block.kind === 'base');
      const roots = blocks.filter(({ key, kind }) => {
        const below = rests.find(([one]) => one === key)?.[1];
        return kind !== 'base' && (!upper.has(key) || (below !== undefined && isBase(below)));
      });
      const alone = roots.filter(
        ({ key, kind }) => kind === 'changed' && !rests.some(([, lower]) => lower === key),
      );
      const files = blocks.filter(({ kind }) => kind === 'file').length;
      return (
        blocks.length <= 24 &&
        files <= options.maxFiles &&
        roots.length - alone.length <= options.maxTowers
      );
    };
    expect(failing(check)).toEqual([]);
  });

  it('gives every block above the turf a block under its centre', () => {
    const check = ({ structure }: Case): boolean => {
      const blocks = byKey(structure);
      return structure.blocks.every((block) => {
        const lower = structure.rests
          .filter(([upper]) => upper === block.key)
          .flatMap(([, key]) => blocks.get(key) ?? []);
        if (block.row === 0) return lower.length === 0;
        const centre = block.x + block.width / 2;
        return lower.some(
          ({ x, width, row, rows }) =>
            row + rows === block.row && x <= centre && centre <= x + width,
        );
      });
    };
    expect(failing(check)).toEqual([]);
  });

  it('never puts two blocks in one place, and keeps all inside its size', () => {
    const check = ({ structure: { blocks, columns, rows } }: Case): boolean =>
      blocks.every(
        (one, index) =>
          one.x >= 0 &&
          one.x + one.width <= columns &&
          one.row + one.rows <= rows &&
          blocks
            .slice(index + 1)
            .every(
              (other) =>
                one.x + one.width <= other.x ||
                other.x + other.width <= one.x ||
                one.row + one.rows <= other.row ||
                other.row + other.rows <= one.row,
            ),
      );
    expect(failing(check)).toEqual([]);
  });

  it('gives every block its own key', () => {
    const check = ({ structure: { blocks } }: Case): boolean =>
      new Set(blocks.map(({ key }) => key)).size === blocks.length;
    expect(failing(check)).toEqual([]);
  });

  it('counts every changed unit, on a block or in the description', () => {
    const check = ({ structure, result }: Case): boolean => {
      const red = structure.blocks.filter(({ kind }) => kind === 'changed');
      const onNotes = red.map(({ note }) => Number(/^and (\d+) more/.exec(note ?? '')?.[1] ?? 0));
      const inWords = Number(/with (\d+) more changes? not/.exec(structure.description)?.[1] ?? 0);
      const counted = onNotes.reduce((sum, count) => sum + count, 0) + inWords;
      return red.length + counted === result.changed.length;
    };
    expect(failing(check)).toEqual([]);
  });

  it('counts every call that is not shown', () => {
    const check = ({ structure, result }: Case): boolean => {
      const files = structure.blocks.filter(({ kind }) => kind === 'file');
      const shown = new Set(files.flatMap(({ sites }) => sites));
      return structure.hiddenSites === result.callSites.length - shown.size;
    };
    expect(failing(check)).toEqual([]);
  });
});
