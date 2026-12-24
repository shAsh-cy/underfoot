import { nameOf, staticKey } from './ast.ts';
import type { Link } from './draft.ts';
import { siteOf, variableOf } from './marks.ts';

/** What the source writes at a link: `a`, or `b` in `a.b`. */
export function writtenName({ node }: Link): string {
  if (node.type === 'MemberExpression') return staticKey(node, 'property') ?? '';
  return nameOf(node) ?? variableOf(node)?.name ?? siteOf(node)?.specifier ?? '';
}
