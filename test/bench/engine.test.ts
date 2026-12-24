import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { crudeAnalyze } from '../../bench/baseline/analyze.ts';
import { crudeUses } from '../../bench/baseline/uses.ts';
import { exitCodeOf, isScan, loadEngine, notice } from '../../bench/engine.ts';
import { analyze } from '../../src/core/analyze.ts';

const nothing = { uses: [], typeUses: [], unparsed: [] };

describe('loading the engine', () => {
  it('takes a scan for a stub when it misses an obvious use', () => {
    expect(isScan(() => nothing)).toBe(false);
    expect(
      isScan(({ files }, name) => ({
        ...nothing,
        uses: files.flatMap((file) => crudeUses(file, name)),
      })),
    ).toBe(true);
  });

  it('is complete only when every part of the real engine is there', async () => {
    const engine = await loadEngine();
    const graphs = existsSync('src/core/graph.ts') && existsSync('src/core/reach.ts');
    expect(engine.complete).toBe(engine.missing.length === 0);
    expect(engine.analyze).toBe(graphs ? analyze : crudeAnalyze);
    expect(engine.scan === null).toBe(engine.missing.includes('findUses'));
  });

  it('says that a result does not count while a part is missing', async () => {
    const engine = await loadEngine();
    expect(notice({ ...engine, complete: true })).toBeNull();
    expect(notice({ ...engine, complete: false, missing: ['reachFrom'] })).toBe(
      'notice: reachFrom not there yet, so this ran with the crude engine. Its result does not count.',
    );
  });

  it('fails a check only on wrong results of the real engine', () => {
    expect([
      exitCodeOf({ complete: true }, 0),
      exitCodeOf({ complete: true }, 1),
      exitCodeOf({ complete: false }, 1),
    ]).toEqual([0, 1, 0]);
  });

  it('finds the uses of a file with either scan', async () => {
    const { findUses } = await loadEngine();
    const files = [{ path: 'a.mjs', text: "import run from 'sample';\nrun(1);\n" }];
    const { uses } = findUses({ kind: 'files', files, aliases: [] }, 'sample');
    expect(uses.some((use) => use.line === 2)).toBe(true);
  });
});
