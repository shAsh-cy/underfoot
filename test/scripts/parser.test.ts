import { readFileSync } from 'node:fs';
import { createRequire, Module } from 'node:module';
import type * as Parser from '@babel/parser';
import { describe, expect, it } from 'vitest';
import { withoutFlow } from '../../scripts/parser.ts';

const PATH = createRequire(import.meta.url).resolve('@babel/parser');
const source = readFileSync(PATH, 'utf8');

/** Runs the text of the parser as Node runs the file. */
function load(text: string): Pick<typeof Parser, 'parse'> {
  const module = new Module(PATH);
  Reflect.apply(Reflect.get(module, '_compile'), module, [text, PATH]);
  return module.exports as Pick<typeof Parser, 'parse'>;
}

const [whole, lean] = [load(source), load(withoutFlow(source))];

const SAMPLES: readonly (readonly [what: string, plugins: Parser.ParserPlugin[], code: string])[] =
  [
    ['JavaScript', ['estree', 'jsx'], 'export const a = async (b) => <p {...b}>{b?.c ?? 1}</p>;'],
    ['TypeScript', ['estree', 'typescript'], 'enum A { B } export function c<T>(d?: T): d is T {}'],
    [
      'decorators',
      ['estree', 'typescript', 'decorators-legacy'],
      '@a class B { @c() #d = 1; constructor(@e private readonly f: string) {} }',
    ],
    [
      'declarations',
      ['estree', ['typescript', { dts: true }]],
      'declare module "a" { export type B = keyof C[number] }',
    ],
    ['code with a mistake', ['estree'], 'let a; let a; return ( type'],
  ];

describe('the parser in the bundles', () => {
  it.each(SAMPLES)('reads %s like the published one', (_, plugins, code) => {
    const outcomes = [whole, lean].map(({ parse }) => {
      try {
        return JSON.stringify(parse(code, { sourceType: 'module', plugins, errorRecovery: true }));
      } catch (error) {
        return String(error);
      }
    });
    expect(outcomes[1]).toBe(outcomes[0]);
  });

  it('is smaller', () => {
    expect(withoutFlow(source).length).toBeLessThan(source.length * 0.85);
  });

  it('stops when the parser looks different', () => {
    expect(() => withoutFlow('const flow = 1;')).toThrow('another layout');
  });

  it('stops when something else uses the part that is left out', () => {
    const more = `${source}\nconsole.log(FLOW_PRAGMA_REGEX);\n`;
    expect(() => withoutFlow(more)).toThrow('FLOW_PRAGMA_REGEX');
  });
});
