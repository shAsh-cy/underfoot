import { describe, expect, it } from 'vitest';
import { childNodes, isNode, nameOf } from '../../src/core/ast.ts';
import { parseFile } from '../../src/core/parse.ts';

describe('parseFile', () => {
  it.each([
    ['a.js', 'const a = <b />;'],
    ['a.cjs', 'return 1;'],
    ['a.mjs', 'export const a = await b;'],
    ['a.ts', 'const a = <T,>(b: T): T => b!;'],
    ['a.tsx', 'const a = (b: string) => <i>{b}</i>;'],
    ['a.d.ts', 'export declare function a(b?: string): void;'],
    ['a.d.mts', 'declare const a: number; export default a;'],
  ])('parses %s', (path, text) => {
    expect(parseFile(path, text).status).toBe('parsed');
  });

  it('reports a file that is not code without throwing', () => {
    expect(parseFile('a.js', 'const = = ;').status).toBe('failed');
  });
});

describe('nodes', () => {
  it('walks children in order and reads names', () => {
    const outcome = parseFile('a.js', 'first; "second"; 3;');
    if (outcome.status === 'failed') throw new Error(outcome.why);
    const statements = [...childNodes(outcome.program)];
    const expressions = statements.flatMap((node) => [...childNodes(node)]);
    expect(expressions.map(nameOf)).toEqual(['first', 'second', null]);
    expect([isNode(null), isNode('a'), nameOf(undefined)]).toEqual([false, false, null]);
  });
});
