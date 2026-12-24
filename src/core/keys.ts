import { type AstNode, isNode, nodeAt, nodesAt, staticKey, textOf } from './ast.ts';
import { isHolder } from './holders.ts';
import { variableOf } from './marks.ts';
import { membersOf, siteMember } from './members.ts';
import type { Source, Variable } from './program.ts';
import { fullPath, rootOf } from './shapes.ts';
import { valuesOf } from './values.ts';
import type { World } from './world.ts';

const DEEPEST = 20;

/** Symbols get names that no property written in the source can have. */
function symbolOf(world: World, node: AstNode): string | null {
  const callee = nodeAt(node, 'callee');
  const path = callee === null ? null : fullPath(callee)?.join('.');
  if (path !== 'Symbol' && path !== 'Symbol.for') return null;
  const text = textOf(nodesAt(node, 'arguments')[0] ?? null) ?? '';
  if (path === 'Symbol.for') return `@for:${text}`;
  const known = world.symbols.get(node);
  if (known !== undefined) return known;
  // By description, so that a new symbol does not give all others another name.
  const name = `@${text}`;
  const count = [...world.symbols.values()].filter((one) => one.split('~')[0] === name).length;
  const made = count === 0 ? name : `${name}~${count + 1}`;
  world.symbols.set(node, made);
  return made;
}

function constantFrom(world: World, source: Source | undefined, depth: number): string | null {
  if (source?.from === 'value' && source.path.length === 0) {
    return constantOf(world, source.node, depth + 1);
  }
  if (source?.from !== 'import') return null;
  const { definitions } = siteMember(world, source.site, source.name);
  const [only, more] = definitions;
  return only === undefined || more !== undefined ? null : constantOf(world, only.value, depth + 1);
}

function constantMember(world: World, node: AstNode, depth: number): string | null {
  const path = fullPath(node);
  if (path?.[0] === 'Symbol' && variableOf(rootOf(node)) === null) return `@@${path[1] ?? ''}`;
  const object = nodeAt(node, 'object');
  const name = staticKey(node, 'property');
  if (object === null || name === null) return null;
  const found = valuesOf(world, object).flatMap((value) =>
    isHolder(value) ? membersOf(world, value, name).definitions : [],
  );
  const [only, more] = found;
  return only === undefined || more !== undefined ? null : constantOf(world, only.value, depth + 1);
}

function lastOf(world: World, node: AstNode, depth: number): string | null {
  const last = nodesAt(node, 'expressions').at(-1);
  return last === undefined ? null : constantOf(world, last, depth + 1);
}

/** The one text, number or symbol that an expression always gives, or null. */
function constantOf(world: World, node: AstNode, depth: number): string | null {
  if (depth > DEEPEST) return null;
  if (node.type === 'Literal') return node.value === null ? null : String(node.value);
  if (node.type === 'TemplateLiteral') return textOf(node);
  if (node.type === 'SequenceExpression') return lastOf(world, node, depth);
  if (node.type === 'CallExpression') return symbolOf(world, node);
  if (node.type === 'MemberExpression') return constantMember(world, node, depth);
  const variable = node.type === 'Identifier' ? variableOf(node) : null;
  return variable?.sources.length === 1 ? constantFrom(world, variable.sources[0], depth) : null;
}

/** The property name behind a key, or null when it is only known at run time. */
export function keyOf(world: World, key: AstNode | string | null): string | null {
  return typeof key === 'string' || key === null ? key : constantOf(world, key, 0);
}

/** The list that a loop variable walks over: `for (const a of list)` or `list.forEach((a) => ...)`. */
function walkedList(variable: Variable): AstNode | null {
  const source = variable.sources.length === 1 ? variable.sources[0] : undefined;
  if (source?.from === 'element' && source.path.length === 0) return source.node;
  if (source?.from !== 'param' || source.index !== 0 || source.path.length > 0) return null;
  return variable.scope.info?.over ?? null;
}

/** What a name of a name of a literal stands for. */
export function literalOf(node: AstNode | null): AstNode | null {
  let at = node;
  for (let steps = 0; steps < DEEPEST && at?.type === 'Identifier'; steps += 1) {
    const sources: readonly Source[] = variableOf(at)?.sources ?? [];
    at = sources.length === 1 && sources[0]?.from === 'value' ? sources[0].node : null;
  }
  return at;
}

/** Every name a key can have, when it walks over a fixed list. Null when that is not known. */
export function keysOf(world: World, key: AstNode | string | null): readonly string[] | null {
  const single = keyOf(world, key);
  if (single !== null) return [single];
  const variable = isNode(key) && key.type === 'Identifier' ? variableOf(key) : null;
  const list = variable === null ? null : literalOf(walkedList(variable));
  if (list?.type !== 'ArrayExpression') return null;
  const names = nodesAt(list, 'elements').map((one) => keyOf(world, one));
  return names.some((name) => name === null) ? null : names.flatMap((name) => name ?? []);
}
