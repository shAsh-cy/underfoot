import { type AstNode, isNode, nameOf } from './ast.ts';
import { nodesIn, staticKey } from './consumer-pattern.ts';
import { literalText } from './consumer-requires.ts';

/** Longest name in a result. */
const MOST_CHARACTERS = 80;

/** Keeps both ends, because the last name of a chain says most. */
function shorten(text: string): string {
  const characters = [...text];
  if (characters.length <= MOST_CHARACTERS) return text;
  const head = characters.slice(0, MOST_CHARACTERS / 2 - 2).join('');
  return `${head}...${characters.slice(-(MOST_CHARACTERS / 2 - 1)).join('')}`;
}

/** Text behind the inner expression, and the field that holds that expression. */
const PARTS: ReadonlyMap<string, readonly [string, (node: AstNode) => string]> = new Map([
  ['MemberExpression', ['object', propertyText]],
  ['JSXMemberExpression', ['object', propertyText]],
  ['TSQualifiedName', ['left', ({ right }) => `.${nameOf(right)}`]],
  ['CallExpression', ['callee', argumentText]],
  ['NewExpression', ['callee', () => '()']],
  ['TaggedTemplateExpression', ['tag', () => '``']],
  ['AwaitExpression', ['argument', () => '']],
  ['ChainExpression', ['expression', () => '']],
  ['TSNonNullExpression', ['expression', () => '']],
  ['TSAsExpression', ['expression', () => '']],
  ['TSSatisfiesExpression', ['expression', () => '']],
]);

function propertyText(node: AstNode): string {
  const name = staticKey(node, 'property');
  if (name === null) return '[]';
  if (node.computed !== true) return `.${name}`;
  return /^\d+$/.test(name) ? `[${name}]` : `['${name}']`;
}

/** Arguments are left out, except the name of a module. */
function argumentText(node: AstNode): string {
  const isRequire = isNode(node.callee) && node.callee.name === 'require';
  const text = isRequire ? literalText(nodesIn(node.arguments)[0]) : null;
  return text === null ? '()' : `('${text}')`;
}

function rootName(node: AstNode): string {
  if (typeof node.name === 'string') return node.name;
  if (node.type === 'ThisExpression') return 'this';
  if (node.type === 'Super') return 'super';
  if (node.type === 'ImportExpression') return `import('${literalText(node.source) ?? ''}')`;
  return '(...)';
}

/** What the code writes, without arguments: `axios.create().get`. */
export function codeName(node: AstNode): string {
  const parts: string[] = [];
  let current = node;
  for (;;) {
    const [field, textOf] = PARTS.get(current.type) ?? [];
    if (field === undefined || textOf === undefined) break;
    parts.push(textOf(current));
    const inner = current[field];
    if (!isNode(inner)) break;
    current = inner;
  }
  return shorten(rootName(current) + parts.reverse().join(''));
}
