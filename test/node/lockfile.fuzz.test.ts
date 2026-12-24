import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { isPackageName } from '../../src/acquire/names.ts';
import { isVersion } from '../../src/acquire/range.ts';
import type { LockfileDiff } from '../../src/node/contract.ts';
import { diffLockfile } from '../../src/node/lockfile.ts';
import { parseYaml } from '../../src/node/yaml.ts';
import { type YamlMap, YamlRefusal } from '../../src/node/yaml-flow.ts';
import { applyEdits, edits, FUZZ_TIMEOUT, fuzz } from '../fuzz.ts';
import { lockOf, npmLock, TOOLS } from './locks.ts';
import { oracle, plainOf } from './yaml-oracle.ts';

/** What every answer must hold, however broken the lockfiles were. */
function expectSound({ bumps, skipped }: LockfileDiff): void {
  for (const { name, from, to, pins } of bumps) {
    expect([isPackageName(name), isVersion(from), isVersion(to)]).toEqual([true, true, true]);
    for (const pin of pins ?? []) {
      expect(pin.from === null || isVersion(pin.from)).toBe(true);
      expect(pin.to === null || isVersion(pin.to)).toBe(true);
    }
  }
  for (const { name, why } of skipped) {
    expect(name.length).toBeLessThanOrEqual(214);
    expect(why).toMatch(/^[A-Z].*\.$/);
  }
}

const pieces = {
  'package-lock.json': [
    '"',
    '{',
    '}',
    '[',
    ',',
    ':',
    'null',
    '"version"',
    '"link":true,',
    '\\u0000',
  ],
  'pnpm-lock.yaml': [
    ' ',
    '\n',
    ': ',
    '- ',
    '&a ',
    '*a',
    '{',
    '}',
    "'",
    '"',
    '#',
    '(',
    '@',
    '|',
    '---\n',
  ],
};

describe.each(TOOLS)('%s', (file) => {
  const [before, after] = [lockOf('jwt-before', file), lockOf('mixed-after', file)];

  it(
    'gives a sound answer after any edits',
    () =>
      fuzz(
        fc.property(edits(pieces[file]), edits(pieces[file]), (first, second) => {
          expectSound(diffLockfile(file, applyEdits(before, first), after));
          expectSound(diffLockfile(file, applyEdits(after, second), applyEdits(after, first)));
        }),
      ),
    FUZZ_TIMEOUT,
  );

  it(
    'gives a sound answer for any text',
    () =>
      fuzz(
        fc.property(fc.oneof(fc.string({ unit: 'binary' }), fc.json()), (text) => {
          expectSound(diffLockfile(file, text, after));
          expectSound(diffLockfile(file, `lockfileVersion: '9.0'\n${text}`, after));
        }),
      ),
    FUZZ_TIMEOUT,
  );
});

describe('npm install trees', () => {
  const name = fc.constantFrom('a', 'b', '@s/c', '__proto__', '../x', '');
  const value = fc.oneof(
    fc.constantFrom('1.0.0', '2.0.0', '^1', 'file:x', 'https://evil.test/a.tgz', true, null, 3),
    fc.jsonValue({ maxDepth: 2 }),
  );
  const names = fc.dictionary(name, value, { maxKeys: 3 });
  const fields = fc.record(
    {
      ...{ name: value, version: value, resolved: value, integrity: value, link: value },
      ...{ inBundle: value, dependencies: names, optionalDependencies: names },
    },
    { requiredKeys: [] },
  );
  const path = fc
    .tuple(fc.constantFrom('', 'packages/x/'), fc.array(name, { minLength: 1, maxLength: 3 }))
    .map(([folder, parts]) => `${folder}${parts.map((one) => `node_modules/${one}`).join('/')}`);
  const tree = fc
    .dictionary(path, fields, { maxKeys: 8 })
    .map((packages) => npmLock({ 'packages/x': {}, ...packages }));

  it(
    'gives a sound answer for any tree, and the same one twice',
    () =>
      fuzz(
        fc.property(tree, tree, (before, after) => {
          const diff = diffLockfile('package-lock.json', before, after);
          expectSound(diff);
          expect(diffLockfile('package-lock.json', before, after)).toEqual(diff);
          expect(diffLockfile('package-lock.json', after, after).bumps).toEqual([]);
        }),
      ),
    FUZZ_TIMEOUT,
  );
});

describe('YAML', () => {
  const token = fc.constantFrom(
    ...[
      'a',
      'b',
      "'c'",
      '"d"',
      "'it''s'",
      '"\\n\\u0041"',
      ': ',
      ':',
      '- ',
      '-',
      ' #',
      '#',
      '{',
      '}',
    ],
    ...['[', ']', ', ', ',', '&a ', '*a', '!t ', '|', '|-', '>-', '? ', '%', '@', '<<', '~', '1.0'],
    ...["'", '"', '\\', '\t', '\r', '\u00a0', '\u2028', 'x y', 'https://e.test/a', 'a@1.0.0(b@2)'],
    ...['...', '---', '- -', 'a: b', 'a:b', '\u{1f600}', '::', ':a', '{a: 1}', '[x, y]', '{}'],
  );
  const line = fc
    .tuple(
      fc.constantFrom(0, 0, 0, 2, 2, 4, 1, 3, 6),
      fc.constantFrom('', '', '- ', '-', 'k: ', 'k:', 'l: ', 'm: ', 'n:', '- k: ', 'p: {', 'q: ['),
      fc.array(token, { maxLength: 3 }),
    )
    .map(([indent, start, tokens]) => `${' '.repeat(indent)}${start}${tokens.join('')}`);

  /** Null when the text is refused. Any other failure ends the test. */
  const read = (text: string): YamlMap | null => {
    try {
      return parseYaml(text);
    } catch (error) {
      expect(error).toBeInstanceOf(YamlRefusal);
      return null;
    }
  };

  it(
    'means the same to the yaml package whenever it is accepted',
    () =>
      fuzz(
        fc.property(fc.array(line, { maxLength: 6 }), (parts) => {
          const text = parts.join('\n');
          const value = read(text);
          if (value !== null) expect(plainOf(value)).toEqual(oracle(text));
        }),
      ),
    FUZZ_TIMEOUT,
  );

  it(
    'means the same after edits of a real lockfile',
    () => {
      const text = lockOf('transitive-after', 'pnpm-lock.yaml');
      return fuzz(
        fc.property(edits(pieces['pnpm-lock.yaml']), (changes) => {
          const edited = applyEdits(text, changes);
          const value = read(edited);
          if (value !== null) expect(plainOf(value)).toEqual(oracle(edited));
        }),
      );
    },
    FUZZ_TIMEOUT,
  );
});
