/** What one statement or expression says about the exports of its file, by its form alone. */
import { type AstNode, childNodes, isNode, nameOf } from '../../src/core/ast.ts';
import { mentionsOf } from './crude.ts';

export type Fact =
  /** `name` is exported, and its value mentions `starts`. */
  | { readonly kind: 'name'; readonly name: string; readonly starts: readonly string[] }
  /** Every export of another file is an export of this one. */
  | { readonly kind: 'all'; readonly from: string }
  /** The exported value is the variable `name`, so its properties are exports as well. */
  | { readonly kind: 'whole'; readonly name: string }
  /** `owner.name = value` for any owner. It counts when the owner is the exported value. */
  | {
      readonly kind: 'property';
      readonly owner: string;
      readonly name: string;
      readonly starts: readonly string[];
    };

const nodes = (value: unknown): readonly AstNode[] =>
  Array.isArray(value) ? value.filter(isNode) : isNode(value) ? [value] : [];

const starts = (value: unknown): readonly string[] =>
  nodes(value).flatMap((node) => [...mentionsOf(node)]);

const named = (name: string | null, value: unknown): readonly Fact[] =>
  name === null ? [] : [{ kind: 'name', name, starts: starts(value) }];

function required(value: unknown): string | null {
  const [call] = nodes(value);
  if (call?.type !== 'CallExpression' || nameOf(call.callee) !== 'require') return null;
  return nameOf(nodes(call.arguments)[0]);
}

const isExports = (value: unknown): boolean => {
  if (nameOf(value) === 'exports') return true;
  const [node] = nodes(value);
  return node?.type === 'MemberExpression' && nameOf(node.property) === 'exports';
};

function objectFacts(node: AstNode): readonly Fact[] {
  return nodes(node.properties).flatMap((property): readonly Fact[] => {
    const from = required(property.argument);
    if (from !== null) return [{ kind: 'all', from }];
    return named(nameOf(property.key), property.value);
  });
}

function wholeFacts(value: unknown): readonly Fact[] {
  const from = required(value);
  if (from !== null) return [{ kind: 'all', from }];
  const [node] = nodes(value);
  if (node?.type === 'ObjectExpression') return objectFacts(node);
  if (node?.type === 'AssignmentExpression') return wholeFacts(node.right);
  const name = nameOf(node) ?? nameOf(node?.id);
  const whole: readonly Fact[] = name === null ? [] : [{ kind: 'whole', name }];
  return [...whole, ...named('default', value)];
}

function assignment(node: AstNode): readonly Fact[] {
  const [left] = nodes(node.left);
  if (left?.type !== 'MemberExpression') return [];
  const name = nameOf(left.property);
  if (name === null || left.computed === true) return [];
  if (name === 'exports') return wholeFacts(node.right);
  if (isExports(left.object)) return named(name, node.right);
  const owner = nameOf(left.object);
  return owner === null ? [] : [{ kind: 'property', owner, name, starts: starts(node.right) }];
}

/** `Object.defineProperty(exports, ...)`, `__exportStar(...)` and the `__export` of esbuild. */
function call(node: AstNode): readonly Fact[] {
  const [first, second, third] = nodes(node.arguments);
  const callee = nameOf(node.callee) ?? nameOf(nodes(node.callee)[0]?.property);
  if (callee === 'defineProperty' && isExports(first)) return named(nameOf(second), third);
  if (callee === '__exportStar') {
    const from = required(first);
    return from === null ? [] : [{ kind: 'all', from }];
  }
  return callee === '__export' && second?.type === 'ObjectExpression' ? objectFacts(second) : [];
}

function declared(node: AstNode): readonly Fact[] {
  const [declaration] = nodes(node.declaration);
  const own = [declaration, ...nodes(declaration?.declarations)].flatMap((one) =>
    named(nameOf(one?.id), one?.id),
  );
  const listed = nodes(node.specifiers).flatMap((one) => named(nameOf(one.exported), one.local));
  return [...own, ...listed];
}

function star(node: AstNode): readonly Fact[] {
  const name = nameOf(node.exported);
  const from = nameOf(node.source);
  if (name !== null) return named(name, node.exported);
  return from === null ? [] : [{ kind: 'all', from }];
}

/** `const api = module.exports`, which later statements add properties to. */
function alias(node: AstNode): readonly Fact[] {
  const name = nameOf(node.id);
  return name !== null && isExports(node.init) ? [{ kind: 'whole', name }] : [];
}

const READERS: Readonly<Record<string, (node: AstNode) => readonly Fact[]>> = {
  AssignmentExpression: assignment,
  CallExpression: call,
  VariableDeclarator: alias,
  ExportNamedDeclaration: declared,
  ExportDefaultDeclaration: (node) => named('default', node.declaration),
  ExportAllDeclaration: star,
};

export function exportFacts(program: AstNode): readonly Fact[] {
  const facts: Fact[] = [];
  const open = [program];
  for (let node = open.pop(); node !== undefined; node = open.pop()) {
    facts.push(...(READERS[node.type]?.(node) ?? []));
    for (const child of childNodes(node)) open.push(child);
  }
  return facts;
}
