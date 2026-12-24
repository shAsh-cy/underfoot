import { type ParserPlugin, parse } from '@babel/parser';
import { type AstNode, childNodes, isNode, pushChildren } from './ast.ts';
import { isComponent, withTemplate } from './component.ts';

export type ParseOutcome =
  | {
      readonly status: 'parsed';
      readonly program: AstNode;
      readonly comments: readonly AstNode[];
    }
  | { readonly status: 'failed'; readonly why: string };

function pluginsFor(path: string): ParserPlugin[] {
  if (/\.d\.[cm]?ts$/.test(path)) return ['estree', ['typescript', { dts: true }]];
  // Only this form knows decorators on parameters, which most code with decorators has.
  if (path.endsWith('.tsx')) return ['estree', 'typescript', 'jsx', 'decorators-legacy'];
  if (/\.[cm]?ts$/.test(path) || isComponent(path)) {
    return ['estree', 'typescript', 'decorators-legacy'];
  }
  return ['estree', 'jsx', 'decorators-legacy'];
}

/** Deeper trees are not code that a person or a compiler wrote. Recursion would not survive them. */
const MOST_LEVELS = 1500;

/** Goes down level by level, so that a deep tree cannot overflow the stack here either. */
function isTooDeep(program: AstNode, isTyped: boolean): boolean {
  let level = [program];
  for (let depth = 0; level.length > 0; depth += 1) {
    if (depth > MOST_LEVELS) return true;
    const next: AstNode[] = [];
    for (const node of level) {
      // Types stand in fields that a walk over plain JavaScript leaves out.
      if (isTyped) next.push(...childNodes(node));
      else pushChildren(node, null, (child) => next.push(child));
    }
    level = next;
  }
  return false;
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
    if (!isNode(program)) return { status: 'failed', why: 'no program' };
    // Every level takes at least one character.
    if (
      text.length > MOST_LEVELS &&
      isTooDeep(program, /\.(?:[cm]?tsx?|vue|svelte|astro)$/.test(path))
    ) {
      return { status: 'failed', why: 'nested too deeply' };
    }
    const comments: unknown = Reflect.get(Object(file), 'comments');
    const found = Array.isArray(comments) ? comments.filter(isNode) : [];
    return {
      status: 'parsed',
      program: isComponent(path) ? withTemplate(program) : program,
      comments: found,
    };
  } catch (error) {
    return { status: 'failed', why: error instanceof Error ? error.message : 'unknown' };
  }
}
