import { deflateRawSync } from 'node:zlib';
import * as fc from 'fast-check';
import { describe, expect, it, vi } from 'vitest';
import { LIMITS } from '../../src/product.ts';
import { decodeShare, encodeShare } from '../../src/render/share.ts';
import { hostileReport } from './hostile.ts';
import { sample } from './samples.ts';

const numRuns = Number(process.env.FUZZ_RUNS ?? 300);

const linkOf = (value: unknown, format = 1): string => {
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  return Buffer.concat([Buffer.from([format]), deflateRawSync(text)]).toString('base64url');
};

const statusOf = async (link: string): Promise<string> => (await decodeShare(link)).status;

describe('share links', () => {
  it('come back as they were, whatever a package is called', async () => {
    const whole = fc.asyncProperty(hostileReport, async ({ results }) => {
      for (const result of results) {
        const outcome = await decodeShare(`#${await encodeShare(result)}`);
        const expected = JSON.parse(JSON.stringify(result, (_, one) => cut(one)));
        const total = result.callSites.length;
        expect(outcome).toEqual({
          status: 'ok',
          shared: { result: expected, shortened: false, total },
        });
      }
    });
    await fc.assert(whole, { numRuns });
  });

  it('never throw and never pass when a character is changed or missing', async () => {
    const link = await encodeShare(sample('reaches'));
    const damage = fc.record({
      at: fc.nat({ max: link.length - 1 }),
      by: fc.constantFrom('', 'A', '_', '%', '\n', 'AAAA'),
    });
    const property = fc.asyncProperty(damage, async ({ at, by }) => {
      const outcome = await decodeShare(link.slice(0, at) + by + link.slice(at + 1));
      expect(['ok', 'damaged']).toContain(outcome.status);
    });
    await fc.assert(property, { numRuns });
    for (let length = 1; length < link.length; length += 1) {
      expect(await statusOf(link.slice(0, length))).toBe('damaged');
    }
  });

  it('never throw on any text or any JSON', async () => {
    const anything = fc.oneof(
      fc.string({ unit: 'binary' }),
      fc.base64String().map((text) => text.replace(/=+$/, '')),
      fc.json().map((text) => linkOf(text)),
      fc.array(fc.jsonValue(), { minLength: 4, maxLength: 4 }).map((value) => linkOf(value)),
    );
    const property = fc.asyncProperty(anything, async (text) => {
      expect(['empty', 'damaged']).toContain(await statusOf(text));
    });
    await fc.assert(property, { numRuns });
  });

  it('are damaged when they hold something else', async () => {
    const good = await encodeShare(sample('unchanged'));
    const zeros = '0'.repeat(3 * 1024 * 1024);
    const bad = [
      linkOf([0, 0, [], []]),
      linkOf([0, 0, 'no table', []]),
      linkOf([0, 0, []]),
      linkOf('{'),
      linkOf('[1,2'),
      linkOf(`[${zeros}`),
      linkOf([1, 0, ['a'], [1, 0, 0, 0, 4, -1, -1, [], [], [], [], [], [], [0, 0, [], [], [9]]]]),
      linkOf([0, 0, [1], [1, 0, 0, 0, 4, -1, -1, [], [], [], [], [], [], [0, 0, [], [], []]]]),
      linkOf([0, 0, ['a'], [2, 0, 0, 0, 4, -1, -1, [], [], [], [], [], [], [0, 0, [], [], []]]]),
      linkOf([0, 0, ['a'], [1, 0, 0, 0, 99, -1, -1, [], [], [], [], [], [], [0, 0, [], [], []]]]),
      linkOf([-1, 0, ['a'], [1, 0, 0, 0, 4, -1, -1, [], [], [], [], [], [], [0, 0, [], [], []]]]),
      linkOf(Buffer.from([0xff, 0xfe]).toString('latin1'), 2),
      `${good}====`,
      `B${good.slice(1)}`,
      'A'.repeat(LIMITS.fragmentBytes + 1),
      '<script>',
    ];
    for (const link of bad) expect(await statusOf(link), link.slice(0, 60)).toBe('damaged');
    expect(await statusOf(good)).toBe('ok');
    expect([await statusOf(''), await statusOf('#')]).toEqual(['empty', 'empty']);
  });

  it('are given up before their text is read when a small link unpacks to a lot', async () => {
    const bomb = linkOf('['.repeat(5 * 1024 * 1024));
    expect(bomb.length).toBeLessThan(LIMITS.fragmentBytes);
    const parse = vi.spyOn(JSON, 'parse');
    try {
      expect(await statusOf(bomb)).toBe('damaged');
      expect(parse).not.toHaveBeenCalled();
    } finally {
      parse.mockRestore();
    }
  });
});

/** The schema allows 1,024 characters, so longer texts are cut. */
const cut = (value: unknown): unknown =>
  typeof value === 'string' && value.length > 1_024 ? `${value.slice(0, 1_021)}...` : value;
