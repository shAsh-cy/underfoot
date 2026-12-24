import { describe, expect, it } from 'vitest';
import { findUses } from '../../src/core/consumer.ts';

const usesIn = (path: string, text: string): readonly string[] =>
  findUses({ kind: 'files', files: [{ path, text }], aliases: [] }, 'sample').uses.map(
    ({ use, members, line }) => `${use} ${members.join('.')} ${line}`,
  );

describe('components', () => {
  it('counts a name that only the template can use', () => {
    const text = "import { go } from 'sample';\nconst other = 1;";
    expect(usesIn('App.vue', text)).toContain('read go 1');
    expect(usesIn('App.svelte', text)).toContain('read go 1');
    expect(usesIn('app.js', text)).not.toContain('read go 1');
  });

  it('counts what a template can do with a value that the script made', () => {
    const text = "import { Thing } from 'sample';\nconst { thing = new Thing() } = props;";
    expect(usesIn('App.vue', text).some((one) => one.endsWith('2'))).toBe(true);
  });

  it('reads TypeScript in a component', () => {
    const text = "import { go } from 'sample';\nconst text: string = go(1) as string;";
    expect(usesIn('App.vue', text)).toContain('call go 2');
  });

  it('leaves a component without names as it is', () => {
    expect(usesIn('App.vue', "import 'sample';")).toEqual(['import  1']);
    expect(usesIn('App.vue', '')).toEqual([]);
  });
});
