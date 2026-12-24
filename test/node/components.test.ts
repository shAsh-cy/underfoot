import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { scriptOf } from '../../src/node/components.ts';
import { readRepository } from '../../src/node/repository.ts';
import { temporaryFolder, writeFiles } from './folder.ts';

const VUE = `<template>
  <p @click="go(1)">{{ text }}</p>
</template>

<script setup lang="ts" generic="Item extends Map<string, number>">
import go from 'sample';
const text: string = go(2);
</script>

<style>p { color: red; }</style>
`;

const ASTRO = `---
import go from 'sample';
const text = go(1);
---
<p>{text}</p>
<script>import go from 'sample'; go(2);</script>
`;

describe('scriptOf', () => {
  it('keeps the code of a component at its line and column', () => {
    const lines = scriptOf(VUE).split('\n');
    expect(lines[5]).toBe("import go from 'sample';");
    expect(lines[6]).toBe('const text: string = go(2);');
    expect(lines.filter((line) => line.trim() !== '')).toHaveLength(2);
    expect(lines).toHaveLength(VUE.split('\n').length);
  });

  it('reads what stands between the fences of a page and its scripts', () => {
    const lines = scriptOf(ASTRO).split('\n');
    expect(lines[2]).toBe('const text = go(1);');
    expect(lines[5]?.trim()).toBe("import go from 'sample'; go(2);");
    expect(lines[5]?.indexOf('import')).toBe('<script>'.length);
    expect(lines[4]?.trim()).toBe('');
  });

  it('is not moved by a letter that grows when it is made small', () => {
    expect(scriptOf('<p>\u0130\u0130</p><SCRIPT>go();</SCRIPT>').trim()).toBe('go();');
  });

  it('gives nothing for a component without a script, or with a tag that never ends', () => {
    expect(scriptOf('<p>text</p>').trim()).toBe('');
    expect(scriptOf('<script lang="ts').trim()).toBe('');
    expect(scriptOf('<script>go()').trim()).toBe('go()');
  });

  it('keeps the length and every line break of any text', async () => {
    const parts = fc.constantFrom('<script', '>', '</script>', '"', '---', '\n', '\r\n', 'go();');
    await fc.assert(
      fc.property(
        fc.array(parts).map((all) => all.join('')),
        (text) => {
          const script = scriptOf(text);
          expect(script).toHaveLength(text.length);
          expect(script.replace(/[^\r\n]/g, '')).toBe(text.replace(/[^\r\n]/g, ''));
        },
      ),
    );
  });

  it('comes to the end of a file full of tags', { timeout: 60_000 }, () => {
    const text = '<script "'.repeat(200_000);
    expect(scriptOf(text)).toHaveLength(text.length);
  });
});

it('reads components as files of the user', async () => {
  const root = temporaryFolder();
  writeFiles(root, { 'src/App.vue': VUE, 'src/Page.astro': ASTRO, 'src/One.svelte': '<p>one</p>' });
  const { files } = await readRepository(root);
  expect(files.map(({ path }) => path)).toEqual([
    'src/App.vue',
    'src/One.svelte',
    'src/Page.astro',
  ]);
  expect(files[0]?.text).toBe(scriptOf(VUE));
});
