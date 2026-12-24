import { type AstNode, isNode } from './ast.ts';
import { nodesIn, staticKey } from './consumer-pattern.ts';
import { lookup, type Scope } from './consumer-scope.ts';
import { isFunction, type Visit } from './consumer-walk.ts';

/** Text of a string, or of a template without holes. */
export function literalText(node: unknown): string | null {
  if (!isNode(node)) return null;
  if (typeof node.value === 'string') return node.value;
  const [only, second] = nodesIn(node.quasis);
  if (!isNode(only) || second !== undefined) return null;
  const cooked: unknown = Reflect.get(Object(only.value), 'cooked');
  return typeof cooked === 'string' ? cooked : null;
}

const isMaker = (call: AstNode): boolean =>
  isNode(call.callee) &&
  (staticKey(call.callee, 'property') ?? call.callee.name) === 'createRequire';

/** `module.require('p')`, and what tests use to get around a stand-in: `jest.requireActual`. */
const LOADING = /^(?:require|requireActual)$/;

/** `require` itself, or a function made by `createRequire`. */
function isRequire(callee: AstNode, scope: Scope): boolean {
  if (callee.type === 'CallExpression') return isMaker(callee);
  if (callee.type === 'MemberExpression') return LOADING.test(staticKey(callee, 'property') ?? '');
  if (callee.type !== 'Identifier') return false;
  const cell = lookup(scope, String(callee.name));
  if (cell === null) return callee.name === 'require';
  return cell.sources.some((source) => {
    if (source.from !== 'flow' || source.base.kind !== 'expression') return false;
    return isMaker(source.base.node);
  });
}

/** True where the file declares a function named `require` of its own. */
export const isOwnRequire = (scope: Scope): boolean =>
  lookup(scope, 'require')?.sources.some(
    (one) => one.from === 'flow' && one.base.kind === 'expression' && isFunction(one.base.node),
  ) === true;

/** Text that is written in place, or under a name that only ever holds this text. */
function writtenText(node: unknown, scope: Scope): string | null {
  if (!isNode(node) || node.type !== 'Identifier') return literalText(node);
  const [source, ...others] = lookup(scope, String(node.name))?.sources ?? [];
  if (source?.from !== 'flow' || others.length > 0 || source.path.length > 0) return null;
  return source.base.kind === 'expression' ? literalText(source.base.node) : null;
}

/** The specifier that a `require` or an `import()` names, or null when it is not known. */
export function specifierOf({ node, scope }: Visit): string | null {
  if (node.type === 'ImportExpression') return writtenText(node.source, scope);
  if (!isNode(node.callee) || !isRequire(node.callee, scope)) return null;
  return writtenText(nodesIn(node.arguments)[0], scope);
}
