/** Finds the unit that stands for a range of V8. */
import { type AstNode, childNodes, isNode } from '../../src/core/ast.ts';
import type { Unit } from '../../src/core/model.ts';
import { parseFile } from '../../src/core/parse.ts';

export interface SourceRange {
  readonly start: number;
  readonly end: number;
}

/** What may stand between the start of a unit and the start of its function. */
const HEAD = /^[\w$\s.#=:,()'"[\]-]*$/;
const TAIL = /^[\s;,)]*$/;
const MOST_HEAD = 200;

function wraps(unit: Unit, range: SourceRange, text: string): boolean {
  if (unit.start > range.start || unit.end < range.end) return false;
  if (range.start - unit.start > MOST_HEAD) return false;
  const head = text.slice(unit.start, range.start);
  return HEAD.test(head) && TAIL.test(text.slice(range.end, unit.end));
}

const insideOf = (unit: Unit, range: SourceRange): boolean =>
  unit.end === range.end && unit.start > range.start && unit.start - range.start <= MOST_HEAD;

/**
 * V8 starts a method at its name and the parser may start it at its parameters or at `static`,
 * so the ranges need not be equal. A nested function is never taken for the one around it.
 */
export function unitAt(units: readonly Unit[], range: SourceRange, text: string): Unit | null {
  const same = units.find((unit) => unit.start === range.start && unit.end === range.end);
  if (same !== undefined) return same;
  const near = units
    .filter((unit) => wraps(unit, range, text) || insideOf(unit, range))
    .filter((unit) => !text.slice(range.start, unit.start).includes('=>'))
    .sort((one, two) => Math.abs(one.start - range.start) - Math.abs(two.start - range.start));
  return near[0] ?? null;
}

const FUNCTION = /^(?:FunctionExpression|ArrowFunctionExpression)$/;

function calledFunction(callee: unknown): AstNode | null {
  if (!isNode(callee)) return null;
  if (FUNCTION.test(callee.type)) return callee;
  return callee.type === 'MemberExpression' && isNode(callee.object)
    ? calledFunction(callee.object)
    : null;
}

/** Functions that a call at module level invokes at once, with the factories it passes in. */
function invokedAtOnce(node: AstNode): readonly AstNode[] {
  const callee = node.type === 'CallExpression' ? calledFunction(node.callee) : null;
  if (callee === null) return [];
  const passed = Array.isArray(node.arguments) ? node.arguments.filter(isNode) : [];
  return [callee, ...passed.filter((one) => FUNCTION.test(one.type))];
}

/** Wrappers whose body is module-level code: a plain IIFE and both functions of a UMD file. */
export function wrappersIn(file: string, text: string): readonly SourceRange[] {
  const outcome = parseFile(file, text);
  if (outcome.status === 'failed') return [];
  const found = new Set<AstNode>();
  const open = [outcome.program];
  for (let node = open.pop(); node !== undefined; node = open.pop()) {
    for (const wrapper of invokedAtOnce(node)) found.add(wrapper);
    for (const child of childNodes(node)) {
      if (!/Function/.test(child.type) || found.has(child)) open.push(child);
    }
  }
  return [...found].map(({ start, end }) => ({ start, end }));
}
