import { describe, expect, it } from 'vitest';
import { type Size, scriptsOf, sizeProblems } from '../../scripts/sizes.ts';

const of = (name: string, bytes: number, most: number): Size => ({
  name,
  bytes,
  most,
  gzip: false,
  why: null,
});

describe('the size check', () => {
  it('stops a size over its budget', () => {
    expect(sizeProblems([of('fonts', 101, 100)])).toEqual(['fonts is over its budget']);
    expect(sizeProblems([of('fonts', 100, 100)])).toEqual([]);
  });

  it('lets a known miss pass, but not grow past its ceiling or stay listed when it is met', () => {
    expect(sizeProblems([of('action', 600_000, 409_600)])).toEqual([]);
    expect(sizeProblems([of('action', 700_000, 409_600)])).toHaveLength(1);
    expect(sizeProblems([of('action', 400_000, 409_600)])).toHaveLength(1);
  });

  it('finds the scripts that a page loads by itself', () => {
    const html = `<script type="module" crossorigin src="/underfoot/assets/index-A1.js"></script>
      <link rel="modulepreload" crossorigin href="/underfoot/assets/dom-B2.js">
      <link rel="stylesheet" crossorigin href="/underfoot/assets/index-C3.css">`;
    expect(scriptsOf(html)).toEqual(['site/dist/assets/index-A1.js', 'site/dist/assets/dom-B2.js']);
  });

  it('says nothing about what was not built', () => {
    expect(sizeProblems([of('engine', 0, 100)])).toEqual([]);
  });
});
