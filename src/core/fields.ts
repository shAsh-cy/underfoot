import {
  type AstNode,
  isFunction,
  nameOf,
  nodeAt,
  nodesAt,
  pushChildren,
  staticKey,
  walkTree,
} from './ast.ts';

/** A member of a class, told apart from a static one of the same name. */
export const placeOf = (member: AstNode): string =>
  `${member.static === true ? 'static ' : ''}${staticKey(member, 'key') ?? ''}`;

/** Fields that get a value while the object is made. */
const fieldsIn = (body: AstNode | null): readonly AstNode[] =>
  (body === null ? [] : nodesAt(body, 'body')).filter(
    (one) => one.type === 'PropertyDefinition' && nodeAt(one, 'value') !== null,
  );

/**
 * What the value of a field takes from its own object: names of members, and null when the object
 * goes to other code.
 */
function readsIn(value: AstNode, className: string | null): ReadonlySet<string | null> {
  const names = new Set<string | null>();
  const isSelf = (node: AstNode | null): boolean =>
    node?.type === 'ThisExpression' || (className !== null && nameOf(node) === className);
  walkTree<null>(value, null, (node, _, push) => {
    if (isFunction(node)) return;
    if (isSelf(node)) names.add(null);
    if (node.type === 'MemberExpression' && isSelf(nodeAt(node, 'object'))) {
      names.add(staticKey(node, 'property'));
    } else pushChildren(node, null, push);
  });
  return names;
}

/**
 * Which other fields are filled before this one, among those that its value reads. A method can
 * read any of them.
 */
export function orderOf(node: AstNode, member: AstNode): string {
  const value = member.type === 'PropertyDefinition' ? nodeAt(member, 'value') : null;
  if (value === null || isFunction(value)) return '';
  const isStatic = member.static === true;
  const reads = readsIn(value, isStatic ? nameOf(nodeAt(node, 'id')) : null);
  if (reads.size === 0) return '';
  const fields = fieldsIn(nodeAt(node, 'body')).filter((one) => (one.static === true) === isStatic);
  const names = new Set(fields.map((one) => staticKey(one, 'key')));
  const isAny = [...reads].some((name) => !names.has(name));
  const before = fields.slice(0, fields.indexOf(member)).flatMap((one) => {
    const name = staticKey(one, 'key');
    return name !== null && (isAny || reads.has(name)) ? [name] : [];
  });
  return before.length === 0 ? '' : ` after ${before.sort().join(' ')}`;
}
