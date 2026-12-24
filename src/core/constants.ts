import { type AstNode, nodeAt, textOf } from './ast.ts';
import { variableOf } from './marks.ts';

type Constant = string | number | boolean | undefined;

/** In an object, because the value can be `undefined`. */
interface Known {
  readonly value: Constant;
}

/** Longer sums of text are joined where they are written. */
const DEEPEST = 6;

type Compute = (a: number, b: number) => number;

const NUMBERS: Readonly<Record<string, Compute>> = {
  '+': (a, b) => a + b,
  '-': (a, b) => a - b,
  '*': (a, b) => a * b,
  '/': (a, b) => a / b,
  '%': (a, b) => a % b,
  '**': (a, b) => a ** b,
  '|': (a, b) => a | b,
  '&': (a, b) => a & b,
  '^': (a, b) => a ^ b,
  '<<': (a, b) => a << b,
  '>>': (a, b) => a >> b,
  '>>>': (a, b) => a >>> b,
};

const SAME = new Set(['==', '===']);
const DIFFERENT = new Set(['!=', '!==']);

function binary(operator: string, a: Constant, b: Constant): Known | null {
  if (typeof a !== typeof b) return null;
  if (SAME.has(operator)) return { value: a === b };
  if (DIFFERENT.has(operator)) return { value: a !== b };
  if (typeof a === 'string' && operator === '+') return { value: `${a}${String(b)}` };
  const compute = NUMBERS[operator];
  if (compute === undefined || typeof a !== 'number' || typeof b !== 'number') return null;
  return { value: compute(a, b) };
}

function unary(operator: string, value: Constant): Known | null {
  if (operator === '!') return { value: !value };
  if (operator === 'void') return { value: undefined };
  if (typeof value !== 'number') return null;
  if (operator === '+') return { value };
  return operator === '-' ? { value: -value } : null;
}

const GLOBALS = new Map<string, Constant>([
  ['undefined', undefined],
  ['Infinity', Number.POSITIVE_INFINITY],
  ['NaN', Number.NaN],
]);

function literal({ value, bigint }: AstNode): Known | null {
  if (typeof bigint === 'string') return null;
  const isPlain = typeof value === 'string' || typeof value === 'number';
  return isPlain || typeof value === 'boolean' ? { value } : null;
}

function named(node: AstNode): Known | null {
  const name = String(node.name);
  return GLOBALS.has(name) && variableOf(node) === null ? { value: GLOBALS.get(name) } : null;
}

type Evaluate = (node: AstNode, depth: number) => Known | null;

const inside = (node: AstNode, field: string, depth: number): Known | null => {
  const part = nodeAt(node, field);
  return part === null || depth > DEEPEST ? null : constantOf(part, depth + 1);
};

const CONSTANTS: Readonly<Record<string, Evaluate>> = {
  BinaryExpression: (node, depth) => {
    const right = inside(node, 'right', depth);
    const left = right === null ? null : inside(node, 'left', depth);
    if (right === null || left === null) return null;
    return binary(String(node.operator), left.value, right.value);
  },
  Identifier: named,
  Literal: literal,
  TemplateLiteral: (node) => {
    const text = textOf(node);
    return text === null ? null : { value: text };
  },
  UnaryExpression: (node, depth) => {
    const inner = inside(node, 'argument', depth);
    return inner === null ? null : unary(String(node.operator), inner.value);
  },
};

/**
 * The value of an expression made of literals only. Compilers write `!0` as `true` and `60 * 1000`
 * as `60000`, which changes nothing.
 */
export const constantOf = (node: AstNode, depth = 0): Known | null =>
  CONSTANTS[node.type]?.(node, depth) ?? null;

/** Text for a value that no other value has. */
export const constantText = (value: Constant): string =>
  Object.is(value, -0) ? 'number -0' : `${typeof value} ${String(value)}`;
