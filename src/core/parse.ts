import { type ParserPlugin, parse } from '@babel/parser';
import { type AstNode, isNode } from './ast.ts';

export type ParseOutcome =
  | { readonly status: 'parsed'; readonly program: AstNode }
  | { readonly status: 'failed'; readonly why: string };

function pluginsFor(path: string): ParserPlugin[] {
  if (/\.d\.[cm]?ts$/.test(path)) return ['estree', ['typescript', { dts: true }]];
  if (path.endsWith('.tsx')) return ['estree', 'typescript', 'jsx'];
  if (/\.[cm]?ts$/.test(path)) return ['estree', 'typescript'];
  return ['estree', 'jsx'];
}

/** The only place that calls the parser. Never throws. */
export function parseFile(path: string, text: string): ParseOutcome {
  try {
    const file: unknown = parse(text, {
      sourceType: 'unambiguous',
      plugins: pluginsFor(path),
      allowReturnOutsideFunction: true,
      errorRecovery: true,
      attachComment: false,
    });
    const program: unknown = Reflect.get(Object(file), 'program');
    if (isNode(program)) return { status: 'parsed', program };
    return { status: 'failed', why: 'no program' };
  } catch (error) {
    return { status: 'failed', why: error instanceof Error ? error.message : 'unknown' };
  }
}
