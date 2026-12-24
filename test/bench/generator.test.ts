import { beforeAll, describe, expect, it } from 'vitest';
import { generateCases, type PlantedCase } from '../../bench/t1/generate.ts';
import { parseFile } from '../../src/core/parse.ts';

const plain = (cases: readonly PlantedCase[]): string =>
  JSON.stringify(cases, (_, value: unknown) => (value instanceof Map ? [...value] : value));

/** Changes that must leave every unit as it was. */
const QUIET = ['rename only', 'format only'];

describe('the generator of planted pairs', () => {
  let cases: readonly PlantedCase[] = [];
  beforeAll(async () => {
    cases = await generateCases();
  }, 30_000);

  it('gives at least 300 cases with one name each', () => {
    expect(cases.length).toBeGreaterThanOrEqual(300);
    expect(new Set(cases.map((one) => one.id)).size).toBe(cases.length);
  });

  it('covers every kind of change in every shape', () => {
    const changes = new Set(cases.map((one) => one.change));
    const shapes = new Set(cases.map((one) => one.shape));
    const both = new Set(cases.map((one) => `${one.change}, ${one.shape}`));
    expect([changes.size, shapes.size]).toEqual([13, 6]);
    expect(both.size).toBe(13 * 6);
    expect(new Set(cases.map((one) => one.consumer))).toEqual(
      new Set(['direct', 'hops', 'untouched']),
    );
  });

  it('gives the same bytes for the same seed and others for another seed', async () => {
    expect(plain(await generateCases())).toBe(plain(cases));
    expect(plain(await generateCases(2))).not.toBe(plain(cases));
  }, 30_000);

  it('writes files that parse, and both versions differ', () => {
    for (const { id, before, after, app } of cases) {
      const files = [...before.files, ...after.files, [app.path, app.text] as const];
      const broken = files.filter(
        ([file, text]) => /js$/.test(file) && parseFile(file, text).status !== 'parsed',
      );
      expect([id, broken]).toEqual([id, []]);
    }
    const same = cases.filter(
      (one) => plain([{ ...one, after: one.before }]) === plain([one]) && one.shape === 'ESM',
    );
    expect(same).toEqual([]);
  });

  it('expects no change where only names or form differ', () => {
    for (const one of cases.filter(({ change }) => QUIET.includes(change))) {
      expect([one.id, one.expect.kind, one.expect.changed]).toEqual([one.id, 'unchanged', []]);
    }
  });

  it('expects a file that only moved to be the same, and one that also changed to reach', () => {
    const moved = cases.filter((one) => one.change === 'moved file' && one.consumer === 'direct');
    const kinds = moved.map((one) => `${one.id.split(',')[0]} ${one.expect.kind}`);
    expect(new Set(kinds)).toEqual(new Set(['moved file 0 unchanged', 'moved file 1 reaches']));
  });

  it('names changed units that the new version has', () => {
    const missing = cases.flatMap(({ id, after, expect: wanted }) =>
      (wanted.changed ?? []).flatMap((unit) => {
        const [file = '', name = ''] = unit.split('#');
        const text = after.files.get(file) ?? '';
        const last = name.split('.').at(-1) ?? '';
        return text.includes(last) && last !== '' ? [] : [`${id}: ${unit}`];
      }),
    );
    expect(missing).toEqual([]);
  });

  it('labels a pair by what its lines reach', () => {
    for (const { id, expect: wanted } of cases) {
      const grades = new Set(wanted.sites.map((site) => site.reach));
      const quiet = wanted.changed?.length === 0 ? 'unchanged' : 'no_path';
      const kind = grades.has('exact') ? 'reaches' : grades.has('name') ? 'may_reach' : quiet;
      expect([id, wanted.kind]).toEqual([id, kind]);
    }
  });
});
