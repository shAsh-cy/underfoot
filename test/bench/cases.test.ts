import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

interface Case {
  readonly id: string;
  readonly from: string;
  readonly to: string;
  readonly expect: { readonly kind: string };
  readonly behaviour: { readonly script: string } | null;
}

const cases = JSON.parse(readFileSync('bench/t3/cases.json', 'utf8')) as readonly Case[];

describe('real release cases', () => {
  it('has one entry per identifier', () => {
    expect(new Set(cases.map((one) => one.id)).size).toBe(cases.length);
  });

  it('covers every kind of result except the uncertain ones by name', () => {
    const kinds = new Set(cases.map((one) => one.expect.kind));
    expect([...kinds].sort()).toEqual(
      ['broken_import', 'cannot_read', 'may_reach', 'no_path', 'reaches', 'unchanged'].sort(),
    );
  });

  it('has a script for every recorded behaviour', () => {
    const scripts = cases.flatMap((one) => (one.behaviour === null ? [] : [one.behaviour.script]));
    expect(scripts.filter((name) => !existsSync(`bench/t3/scripts/${name}`))).toEqual([]);
  });
});
