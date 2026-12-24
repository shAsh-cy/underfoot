import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { chooseFall, type FallPlan, inSlices, planFall, turnOf } from '../../site/scene/fall.ts';
import { Meter, Stepper } from '../../site/scene/frames.ts';
import { boxOf, geometryOf, overlap } from '../../site/scene/geometry.ts';
import { DURATIONS } from '../../site/scene/motion.ts';
import { createWorld } from '../../site/scene/physics.ts';
import { posterHtml } from '../../site/scene/poster.ts';
import { prepare } from '../../site/scene/rehearse.ts';
import { buildStructure } from '../../site/scene/structure.ts';
import type { PackageResult } from '../../src/core/result.ts';
import { structureOf as build, load } from './scene-mounted.ts';
import { madeResults, recordedResults } from './scene-results.ts';

const SIZE = { width: 820, height: 768, turf: 112 };

describe('the description', () => {
  const [reaching, quiet] = [load('reaches'), load('no_path')];
  const say = (result: PackageResult): string =>
    buildStructure(result, { maxFiles: 5, maxTowers: 3 }).description;

  it('counts calls, or exports when the reader gave no files', () => {
    const exported = reaching.callSites.map((site) => ({ ...site, file: '', line: 0 }));
    expect(say(reaching)).toMatch(/^2 of 3 calls stand on parse\(\), which changed in/);
    expect(say({ ...reaching, callSites: exported })).toMatch(/^2 of 3 exports stand on parse/);
    expect(say({ ...quiet, callSites: [] })).toMatch(/^We found no call into /);
  });

  it('never shows an empty file name', () => {
    const [first] = reaching.callSites;
    if (first === undefined) throw new Error('no call sites');
    const callSites = [{ ...first, file: '', line: 0 }];
    const { blocks } = buildStructure({ ...reaching, callSites }, { maxFiles: 5, maxTowers: 3 });
    expect(blocks.filter(({ kind }) => kind === 'file').map(({ label }) => label)).toEqual([
      first.name,
    ]);
  });
});

describe('geometry', () => {
  it('fits every recorded structure into the host', () => {
    for (const name of ['reaches', 'reaches-large', 'cannot_read']) {
      const structure = build(name);
      const geometry = geometryOf(structure, SIZE);
      for (const block of structure.blocks) {
        const { x, y, width, height } = boxOf(block, geometry);
        expect(x - width / 2).toBeGreaterThanOrEqual(0);
        expect(x + width / 2).toBeLessThanOrEqual(SIZE.width);
        expect(y - height / 2).toBeGreaterThanOrEqual(0);
        expect(y + height / 2).toBeLessThanOrEqual(geometry.ground);
      }
    }
  });

  it('sees turned boxes that touch and that do not', () => {
    const flat = { x: 0, y: 0, width: 100, height: 20, angle: 0 };
    const turned = { ...flat, angle: Math.PI / 2 };
    expect(overlap(flat, { ...turned, x: 58 }, 0)).toBe(true);
    expect(overlap(flat, { ...turned, x: 62 }, 0)).toBe(false);
    expect(overlap(flat, { ...flat, x: 90, y: 25, angle: 0.4 }, 0)).toBe(true);
    expect(overlap(flat, { ...flat, x: 90, y: 45, angle: 0.4 }, 0)).toBe(false);
  });
});

function run<Result>(work: Generator<void, Result>): Result {
  for (;;) {
    const { done, value } = work.next();
    if (done === true) return value;
  }
}

describe('the fall', () => {
  const plan: FallPlan = planFall(build('reaches'), geometryOf(build('reaches'), SIZE));

  it('is the same for the same structure', () => {
    const [first, second] = [
      run(chooseFall(plan, createWorld)),
      run(chooseFall(plan, createWorld)),
    ];
    expect(second.seed).toBe(first.seed);
    expect([...second.poses]).toEqual([...first.poses]);
  });

  it('gives poses only to blocks that may move', () => {
    const moved = [...run(chooseFall(plan, createWorld)).poses.keys()].toSorted();
    const loose = build('reaches').blocks.filter((block) => block.loose);
    expect(moved).toEqual(loose.map(({ key }) => key).toSorted());
  });

  it('keeps every name readable even after a hard throw', () => {
    const world = createWorld(plan, 3, null);
    const [file] = plan.actors.filter(({ isFile, role }) => isFile && role === 'loose');
    const key = file?.key ?? '';
    for (let step = 0; step < 600; step += 1) {
      if (step === 100) world.hold(key, plan.width, 0);
      if (step === 108) world.hold(null, 0, 0);
      world.step();
      for (const { angle } of world.poses().values()) expect(turnOf(angle)).toBeLessThan(1.484);
    }
  });

  it('is worked out in short slices', async () => {
    let clock = 0;
    let pauses = 0;
    const work = function* (): Generator<void, string> {
      for (let step = 0; step < 10; step += 1) {
        clock += 2;
        yield;
      }
      return 'done';
    };
    const pause = (): Promise<void> => {
      pauses += 1;
      return Promise.resolve();
    };
    const slices = { now: () => clock, pause, budgetMs: 5, isStale: () => false };
    expect(await inSlices(work(), slices)).toBe('done');
    expect(pauses).toBe(3);
    const isStale = (): boolean => pauses > 4;
    expect(await inSlices(work(), { ...slices, isStale })).toBeNull();
    expect(pauses).toBe(5);
  });

  it('ends in a drawn position when the physics cannot be loaded', async () => {
    const backstage = {
      now: () => 0,
      idle: () => Promise.resolve(),
      pause: () => Promise.resolve(),
      load: () => Promise.reject(new Error('offline')),
      isStale: () => false,
    };
    const { rehearsed, geometry } = prepare(build('reaches'), SIZE, backstage);
    const { create, end } = await rehearsed;
    expect(create).toBeNull();
    expect(end.size).toBe(7);
    const red = [...end].find(([key]) => key.includes('parse.js#parse'));
    expect(red?.[1].y).toBeGreaterThan(geometry.ground);
  });
});

describe('frames', () => {
  it('turns uneven frames into even steps', () => {
    const stepper = new Stepper();
    const steps = [10, 10, 30, 0, 17].map((elapsed) => stepper.advance(elapsed).steps);
    expect(steps).toEqual([0, 1, 2, 0, 1]);
    expect(stepper.advance(10_000).steps).toBe(3);
  });

  it('saves dust first and shadows second, after ten slow frames each', () => {
    const meter = new Meter();
    const record = (count: number, frame: number): number => {
      for (let index = 0; index < count; index += 1) meter.record(frame, 1);
      return meter.savings;
    };
    expect([record(9, 25), record(1, 16), record(9, 25), record(1, 25), record(10, 25)]).toEqual([
      0, 0, 0, 1, 2,
    ]);
    expect(meter.summary()).toEqual({ median: 25, high: 25, script: 1 });
  });
});

describe('the poster', () => {
  it('uses only sizes that the style sheet knows, for every result', () => {
    const css = readFileSync('site/scene/poster.css', 'utf8');
    const known = new Set([...css.matchAll(/^\.([a-z]\d+) \{/gm)].map(([, name]) => name));
    const used = [...recordedResults(), ...madeResults(300)].flatMap(([, result]) =>
      [
        { maxFiles: 5, maxTowers: 3 },
        { maxFiles: 3, maxTowers: 2 },
      ].flatMap((options) =>
        posterHtml(buildStructure(result, options)).match(/\b[ctxwrh]\d+(?=[ "])/g),
      ),
    );
    expect([...new Set(used)].filter((name) => name !== null && !known.has(name))).toEqual([]);
  });

  it('has all text, no inline style and no markup from names', () => {
    const structure = build('reaches');
    const [first] = structure.blocks;
    if (first === undefined) throw new Error('no blocks');
    const hostile = { ...first, label: '<img src=x onerror="a">', note: "'&`" };
    const html = posterHtml({ ...structure, blocks: [...structure.blocks, hostile] });
    expect(html).not.toMatch(/style=|<img|onerror="/);
    for (const { label } of structure.blocks) expect(html).toContain(`>${label}<`);
    expect(html.match(/class="block /g)).toHaveLength(structure.blocks.length + 1);
  });
});

describe('a broken import', () => {
  it('names the export that each call lost', () => {
    const result = load('broken_import');
    const [site] = result.callSites;
    const [finding] = result.surface;
    if (site === undefined || finding === undefined) throw new Error('no broken import');
    const place = { file: site.file, line: site.line };
    const surface = ['first', 'second'].map((name) => ({ ...finding, name, uses: [place] }));
    const callSites = ['kit.second', 'kit.first'].map((name, index) => ({
      ...site,
      name,
      line: 50 + index,
    }));
    const { blocks } = buildStructure(
      { ...result, surface, callSites },
      { maxFiles: 5, maxTowers: 3 },
    );
    const gaps = blocks.filter(({ kind }) => kind === 'gap').map(({ label }) => label);
    expect(gaps.toSorted()).toEqual(['first', 'second']);
  });
});

describe('the style sheets', () => {
  const read = (name: string): string => readFileSync(`site/${name}`, 'utf8');
  const tokens = read('tokens.css');
  const scene = `${read('scene/scene.css')}\n${read('scene/poster.css')}`;

  it('use only colours from the tokens', () => {
    expect(scene).not.toMatch(/#[0-9a-f]{3,8}\b(?![^{]*\{)|\b(?:rgba?|hsla?|oklch|lab|lch)\(/i);
    expect(scene).not.toMatch(/:\s*[^;{}]*\b(?:black|gr[ae]y|white|silver)\b/i);
  });

  it('have no grey or black shadow', () => {
    const colours = new Map(
      [...tokens.matchAll(/(--[\w-]+):\s*oklch\(([\d.]+) ([\d.]+) /g)].map(([, name, , chroma]) => [
        name,
        Number(chroma),
      ]),
    );
    const shadows = [...scene.matchAll(/(?:box-shadow|--shade|--rim):([^;]+);/g)].map(
      ([, value = '']) => value,
    );
    const used = shadows.flatMap((value) => value.match(/var\(--[\w-]+/g) ?? []);
    const named = used.map((one) => one.slice(4)).filter((name) => colours.has(name));
    expect(named.length).toBeGreaterThan(10);
    expect(named.filter((name) => (colours.get(name) ?? 0) === 0)).toEqual([]);
    expect(tokens).not.toMatch(/rgba\(0, ?0, ?0|#000/);
  });

  it('share their durations with the script', () => {
    for (const [name, value] of Object.entries(DURATIONS)) {
      expect(tokens).toContain(`--${name}: ${value}ms;`);
    }
  });
});
