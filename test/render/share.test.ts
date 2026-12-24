import { describe, expect, it } from 'vitest';
import type { CallSite, PackageResult, Reach } from '../../src/core/result.ts';
import { RESULT_SCHEMA, type Schema } from '../../src/core/schema.ts';
import { LIMITS } from '../../src/product.ts';
import type { SharedResult } from '../../src/render/contract.ts';
import { decodeShare, encodeShare } from '../../src/render/share.ts';
import { RESULT_SHAPE, type Shape } from '../../src/render/share-shape.ts';
import { crowded, SAMPLES, sample } from './samples.ts';

async function decoded(link: string): Promise<SharedResult> {
  const outcome = await decodeShare(link);
  if (outcome.status !== 'ok') throw new Error(outcome.status);
  return outcome.shared;
}

/** A result with many call sites that have little in common, so that they do not compress away. */
function spread(count: number, reachOf: (index: number) => Reach): PackageResult {
  const large = sample('reaches-large');
  const [first] = large.callSites;
  const word = (index: number): string => (Math.imul(index + 1, 2_654_435_761) >>> 0).toString(36);
  const sites = Array.from({ length: count }, (_, index) => {
    const reach = reachOf(index);
    const changed = reach === 'exact' || reach === 'name' ? index % 4 : null;
    return {
      ...first,
      line: index,
      name: word(index),
      file: `${word(index * 7)}.ts`,
      reach,
      changed,
    };
  });
  return { ...large, callSites: sites as readonly CallSite[] };
}

/** The shape and the schema say the same, in the same order. */
function describeShape(shape: Shape): unknown {
  if (shape.of === 'maybe') return { null: describeShape(shape.inner) };
  if (shape.of === 'list') return [describeShape(shape.inner)];
  if (shape.of === 'word') return shape.words;
  if (shape.of !== 'record') return shape.of;
  return Object.entries(shape.fields).map(([name, inner]) => [name, describeShape(inner)]);
}

function describeSchema(schema: Schema): unknown {
  if (schema.nullable === true) return { null: describeSchema({ ...schema, nullable: false }) };
  if (schema.items !== undefined) return [describeSchema(schema.items)];
  if (schema.type === 'integer') return 'count';
  if (schema.type === 'boolean') return 'flag';
  if (schema.type === 'string') return schema.enum ?? 'text';
  return Object.entries(schema.properties ?? {}).map(([name, inner]) => [
    name,
    describeSchema(inner),
  ]);
}

describe('encodeShare', () => {
  it('writes what the schema of a result describes', () => {
    expect(describeShape(RESULT_SHAPE)).toEqual(describeSchema(RESULT_SCHEMA));
  });

  it.each(SAMPLES)('keeps every byte of %s', async (name) => {
    const link = await encodeShare(sample(name));
    const { result, shortened, total } = await decoded(link);
    expect(JSON.stringify(result)).toBe(JSON.stringify(sample(name)));
    expect([shortened, total]).toEqual([false, sample(name).callSites.length]);
    expect(link).toMatch(/^[\w-]+$/);
  });

  it('drops the weakest call sites first and says so', async () => {
    const reaches: readonly Reach[] = ['unresolved', 'none', 'name', 'exact'];
    const full = spread(2_000, (index) => reaches[index % 4] ?? 'none');
    const link = await encodeShare(full);
    expect(link.length).toBeLessThanOrEqual(LIMITS.fragmentBytes);
    expect(link.length).toBeGreaterThan(LIMITS.fragmentBytes * 0.95);
    const { result, shortened, total } = await decoded(link);
    expect([shortened, total]).toEqual([true, 2_000]);
    expect(result.callSites.length).toBeGreaterThan(100);
    expect(new Set(result.callSites.map((site) => site.reach))).toEqual(new Set(['exact']));
    /** The order of the result stays. */
    const lines = result.callSites.map((site) => site.line);
    expect(lines).toEqual(lines.toSorted((one, other) => one - other));
  });

  it('trims other lists before it drops the last strong call sites', async () => {
    const base = spread(3, () => 'exact');
    const [unit] = base.changed;
    const changed = Array.from({ length: 4_000 }, (_, index) => ({
      ...unit,
      id: `${(Math.imul(index, 2_654_435_761) >>> 0).toString(36)}#${index}`,
    })) as PackageResult['changed'];
    const callSites = base.callSites.map((site, index) => ({ ...site, changed: 3_000 + index }));
    const { result, shortened } = await decoded(await encodeShare({ ...base, changed, callSites }));
    expect([shortened, result.callSites.length]).toEqual([true, 3]);
    expect(result.callSites.map((site) => result.changed[site.changed ?? -1]?.id)).toEqual(
      [3_000, 3_001, 3_002].map((index) => changed[index]?.id),
    );
  });

  it('cuts texts that are longer than a result may have', async () => {
    const long = 'x'.repeat(3_000);
    const [finding] = crowded.surface;
    const surface = [{ ...finding, before: long }] as PackageResult['surface'];
    const { result } = await decoded(await encodeShare({ ...crowded, detail: long, surface }));
    expect(result.detail).toBe(`${'x'.repeat(1_021)}...`);
    expect(result.surface[0]?.before).toHaveLength(1_024);
  });

  it('gives an empty link when nothing fits', async () => {
    /** Numbers of a fixed sequence, which deflate cannot shorten. */
    let seed = 1;
    const noise = (): string =>
      Array.from({ length: 1_000 }, () => {
        seed = Math.imul(seed, 48_271) >>> 0;
        return String.fromCharCode(0x4e00 + (seed % 20_000));
      }).join('');
    const { read } = crowded;
    const names = { package: noise(), from: noise(), to: noise(), detail: noise() };
    const lists = { ...read, notFollowed: [noise(), noise()], unparsed: [noise(), noise()] };
    expect(await encodeShare({ ...crowded, ...names, read: lists })).toBe('');
  });
});
