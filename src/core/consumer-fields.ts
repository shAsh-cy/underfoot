import { type AstNode, isNode } from './ast.ts';
import type { FileFacts } from './consumer-facts.ts';
import { staticKey } from './consumer-pattern.ts';
import { type Cell, lookup, type Scope, thisScope } from './consumer-scope.ts';
import { isClass, type Visit } from './consumer-walk.ts';

/** Classes of one file that code can hold as a whole, so that any code can read their fields. */
const OPEN = new WeakMap<FileFacts, ReadonlySet<AstNode>>();

/** `S.a` and `this.a` say which field they read. Every other place can read all of them. */
const readsOne = ({ parent, key }: Visit): boolean =>
  parent?.node.type === 'MemberExpression' &&
  key === 'object' &&
  staticKey(parent.node, 'property') !== null;

const classesIn = (cell: Cell | null | undefined): readonly AstNode[] =>
  (cell?.sources ?? []).flatMap((source) =>
    source.from === 'flow' && source.base.kind === 'expression' && isClass(source.base.node)
      ? [source.base.node]
      : [],
  );

function openClasses(facts: FileFacts): ReadonlySet<AstNode> {
  const known = OPEN.get(facts);
  if (known !== undefined) return known;
  const open = new Set([...facts.exports.values()].flatMap(classesIn));
  for (const visit of facts.visits) {
    const { node, scope } = visit;
    if (readsOne(visit)) continue;
    if (node.type === 'ThisExpression') open.add(thisScope(scope).node);
    if (node.type !== 'Identifier') continue;
    for (const one of classesIn(lookup(scope, String(node.name)))) open.add(one);
  }
  OPEN.set(facts, open);
  return open;
}

/** Whether the scan sees every read of the fields of the class around a place. */
export function isClosedClass(facts: FileFacts, scope: Scope): boolean {
  const { kind, node } = thisScope(scope);
  const isPlain = kind === 'class' && node.type === 'ClassDeclaration' && !isNode(node.superClass);
  return isPlain && !openClasses(facts).has(node);
}
