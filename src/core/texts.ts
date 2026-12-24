import { type AstNode, nodeAt, nodesAt, type Push, textOf } from './ast.ts';
import { constantOf, constantText } from './constants.ts';
import { type Draft, put, type Write } from './draft.ts';

const writeLiteral: Write = (draft, node) => {
  const { regex, bigint, value } = node;
  if (typeof regex === 'object' && regex !== null) {
    put(draft, `/${String(Reflect.get(regex, 'pattern'))}/${Reflect.get(regex, 'flags')}`, node);
  } else if (typeof bigint === 'string') put(draft, `${bigint}n`, node);
  else if (value === null) put(draft, 'null', node);
  else putConstant(draft, node);
};

/** The operands of `a + b + c`, from left to right. */
function operandsOf(node: AstNode): readonly AstNode[] {
  const operands: AstNode[] = [];
  let at: AstNode | null = node;
  while (at !== null && at.type === 'BinaryExpression' && at.operator === '+') {
    operands.push(nodeAt(at, 'right') ?? at);
    at = nodeAt(at, 'left');
  }
  if (at !== null) operands.push(at);
  return operands.reverse();
}

const quasi = (text: string): Record<string, unknown> => ({ value: { cooked: text } });

/** `a${b}c` and `d` as one template, or null when one of them is not text. */
function joined(first: AstNode, second: AstNode): AstNode | null {
  const [before, after] = [piecesOf(first), piecesOf(second)];
  if (before === null || after === null) return null;
  const middle = `${before.texts.at(-1) ?? ''}${after.texts[0] ?? ''}`;
  const values = [...before.values, ...after.values];
  if (values.length === 0) return { ...first, type: 'Literal', value: middle };
  return {
    ...first,
    type: 'TemplateLiteral',
    quasis: [...before.texts.slice(0, -1), middle, ...after.texts.slice(1)].map(quasi),
    expressions: values,
  };
}

interface Pieces {
  readonly texts: readonly string[];
  readonly values: readonly unknown[];
}

function piecesOf(node: AstNode): Pieces | null {
  const text = textOf(node);
  if (text !== null) return { texts: [text], values: [] };
  if (node.type !== 'TemplateLiteral' || !Array.isArray(node.quasis)) return null;
  const values: readonly unknown[] = Array.isArray(node.expressions) ? node.expressions : [];
  return { texts: node.quasis.map((one) => cookedOf(one, 'cooked')), values };
}

/** Joins text that is added up, which compilers do as well. */
const writeSum: Write = (draft, node, push) => {
  const parts: AstNode[] = [];
  for (const one of operandsOf(node)) {
    const last = parts.at(-1);
    const both = last === undefined ? null : joined(last, one);
    if (both === null) parts.push(one);
    else parts[parts.length - 1] = both;
  }
  if (parts.length > 1) put(draft, `+ ${parts.length}`, node);
  for (const one of parts) push(one, null);
};

const writeBinary: Write = (draft, node, push) => {
  if (putConstant(draft, node)) return;
  if (node.operator === '+') {
    writeSum(draft, node, push);
    return;
  }
  put(draft, String(node.operator), node);
  for (const side of [nodeAt(node, 'left'), nodeAt(node, 'right')]) {
    if (side !== null) push(side, null);
  }
};

function putConstant(draft: Draft, node: AstNode): boolean {
  const constant = constantOf(node);
  if (constant !== null) put(draft, constantText(constant.value), node);
  return constant !== null;
}

const writeUnary: Write = (draft, node, push) => {
  const argument = nodeAt(node, 'argument');
  if (argument === null || putConstant(draft, node)) return;
  put(draft, `unary ${String(node.operator)}`, node);
  push(argument, null);
};

const cookedOf = (one: unknown, field: string): string =>
  String(Reflect.get(Object(Reflect.get(Object(one), 'value')), field));

const writeTemplate: Write = (draft, node, push) => {
  const text = textOf(node);
  if (text !== null) put(draft, `string ${text}`, node);
  else writeQuasis(draft, node, 'cooked', push);
};

function writeQuasis(draft: Draft, node: AstNode, field: string, push: Push<null>): void {
  const list: readonly unknown[] = Array.isArray(node.quasis) ? node.quasis : [];
  const quasis = list.map((one) => cookedOf(one, field));
  put(draft, `template ${JSON.stringify(quasis)}`, node);
  for (const one of nodesAt(node, 'expressions')) push(one, null);
}

const writeTagged: Write = (draft, node, push) => {
  const tag = nodeAt(node, 'tag');
  const template = nodeAt(node, 'quasi');
  if (tag === null || template === null) return;
  writeQuasis(draft, template, 'raw', push);
  push(tag, null);
};

/** How literals, templates and operators are written. */
export const WRITE_TEXTS: Readonly<Record<string, Write>> = {
  BinaryExpression: writeBinary,
  Literal: writeLiteral,
  TaggedTemplateExpression: writeTagged,
  TemplateLiteral: writeTemplate,
  UnaryExpression: writeUnary,
};
