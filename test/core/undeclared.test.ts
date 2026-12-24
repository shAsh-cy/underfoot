import { describe, expect, it, vi } from 'vitest';
import { pack } from '../fixtures-pack.ts';
import { compareExports } from './support.ts';

vi.mock('../../src/core/consumer.ts', () => import('./uses.ts'));

const LOW = 'exports.low = (n) => n; exports.high = (n) => n + 1;';
const IMPORT = 'const low_1 = require("./low.js");';
const RUN = 'exports.run = (n) => (0, low_1.low)(n) + 1;';

/** Compares two texts of the entry file, next to a module that both versions load. */
function changeOf(before: string, after: string): readonly unknown[] {
  const [old, now] = [before, after].map((text, index) =>
    pack(
      { 'index.js': `require("./low.js");\n${text}`, 'low.js': LOW },
      { version: `1.0.${index}` },
    ),
  );
  if (old === undefined || now === undefined) throw new Error('two versions are needed');
  const { changed } = compareExports(old, now);
  return changed.map(({ id, changes, names, before: was, after: is }) =>
    [id, ...changes, ...names, was.line, is.line].join(' '),
  );
}

describe('names of modules that nothing declares', () => {
  it.each([
    ['now declared', RUN, `${IMPORT}\n${RUN}`, 'index.js#exports.run now_resolves low 2 3'],
    [
      'not declared any more',
      `${IMPORT}\n${RUN}`,
      RUN,
      'index.js#exports.run no_longer_resolves low 3 2',
    ],
    [
      'now declared, while another name is still missing',
      'exports.run = (n) => (0, low_1.low)(n) + other_1.b;',
      `${IMPORT}\nexports.run = (n) => (0, low_1.low)(n) + other_1.b;`,
      'index.js#exports.run now_resolves low 2 3',
    ],
  ])('tells a name that is %s', (_, before, after, expected) => {
    expect(changeOf(before, after)).toEqual([expected]);
  });

  it.each([
    ['other code', RUN, `${IMPORT}\nexports.run = (n) => (0, low_1.low)(n) + 2;`],
    ['another member', RUN, `${IMPORT}\nexports.run = (n) => (0, low_1.high)(n) + 1;`],
    ['a member that is not there', RUN, `${IMPORT}\n${RUN}`.replaceAll('low)', 'none)')],
    ['another name that nothing declares', RUN, RUN.replace('low_1', 'high_1')],
    ['another member of such a name', RUN, RUN.replace('low_1.low', 'low_1.high')],
  ])('reports %s as another body', (_, before, after) => {
    expect(changeOf(before, after)).toEqual([
      expect.stringMatching(/^index\.js#exports\.run body /),
    ]);
  });

  it('finds no change when the same name is missing in both versions', () => {
    expect(changeOf(RUN, RUN)).toEqual([]);
  });

  it('still tells a global that a module replaces', () => {
    const run = 'exports.run = (n) => jQuery.low(n);';
    expect(changeOf(run, `const jQuery = require("./low.js");\n${run}`)).toEqual([
      'index.js#exports.run now_resolves low 2 3',
    ]);
  });
});
