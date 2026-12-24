import { type AstNode, isNode } from './ast.ts';
import type { FileFacts } from './consumer-facts.ts';
import { type Fallback, readPattern, staticKey } from './consumer-pattern.ts';
import {
  type Base,
  type Cell,
  cellIn,
  lookup,
  moduleScope,
  type Scope,
  scopeOf,
  thisScope,
} from './consumer-scope.ts';
import type { Visit } from './consumer-walk.ts';

/** Longest property path that is tracked as a variable of its own. */
const MOST_STEPS = 4;

/** `this.cache` or `module.exports.a` as text, with the scope that owns its first name. */
function propertyPlace(node: AstNode, scope: Scope): { home: Scope; text: string } | null {
  const steps: string[] = [];
  let current = node;
  while (current.type === 'MemberExpression' && isNode(current.object)) {
    const name = staticKey(current, 'property');
    if (name === null || steps.length === MOST_STEPS) return null;
    steps.unshift(name);
    current = current.object;
  }
  if (steps.length === 0) return null;
  if (current.type === 'ThisExpression') {
    return { home: thisScope(scope), text: `this.${steps.join('.')}` };
  }
  if (current.type !== 'Identifier') return null;
  const root = String(current.name);
  return {
    home: scopeOf(scope, root) ?? moduleScope(scope),
    text: `${root}.${steps.join('.')}`,
  };
}

/** The cell of an assigned property, or null when nothing assigns it. */
export function propertyCell(node: AstNode, scope: Scope): Cell | null {
  const place = propertyPlace(node, scope);
  return place === null ? null : (place.home.cells.get(place.text) ?? null);
}

type FindCell = (target: AstNode) => Cell | null;

/** Lets a value flow into every name of a pattern. */
function flow(
  facts: FileFacts,
  pattern: AstNode,
  cellOf: FindCell,
  scope: Scope,
  base: Base | null,
  prefix: readonly string[],
): void {
  const { leaves, picks, annotation } = readPattern(pattern);
  const typed =
    annotation === null ? null : ({ kind: 'annotation', type: annotation, scope } as const);
  const bases = [base, typed].filter((one) => one !== null);
  const startOf = ({ node }: Fallback): Base => ({ kind: 'expression', node, scope });
  for (const { target, path, fallbacks } of leaves) {
    const sources = cellOf(target)?.sources;
    for (const one of bases) {
      sources?.push({ from: 'flow', base: one, path: [...prefix, ...path] });
    }
    for (const one of fallbacks) {
      sources?.push({ from: 'flow', base: startOf(one), path: one.path });
    }
  }
  for (const pick of picks) {
    for (const one of bases) {
      facts.picks.push({ pick, base: one, path: [...prefix, ...pick.path] });
    }
    for (const one of pick.fallbacks) {
      facts.picks.push({ pick, base: startOf(one), path: one.path });
    }
  }
}

/** Declares the names of a pattern in a scope. */
export function bind(
  facts: FileFacts,
  pattern: AstNode,
  home: Scope,
  base: Base | null,
  prefix: readonly string[],
): void {
  const declare: FindCell = (target) =>
    target.type === 'Identifier' ? cellIn(home, String(target.name)) : null;
  flow(facts, pattern, declare, home, base, prefix);
}

/** Names that are assigned and never declared. They belong to every file. */
const GLOBAL = new WeakSet<Cell>();

function globalCell(module: Scope, name: string): Cell {
  const cell = cellIn(module, name);
  GLOBAL.add(cell);
  return cell;
}

/** Whether the scan sees every read of what a pattern writes to: only names of the file do. */
export const isOwnTarget = (pattern: AstNode, scope: Scope): boolean =>
  readPattern(pattern).leaves.every(({ target }) => {
    const cell = target.type === 'Identifier' ? lookup(scope, String(target.name)) : null;
    return cell !== null && !GLOBAL.has(cell);
  });

export function bindAssignment(facts: FileFacts, { node, scope }: Visit): void {
  if (!isNode(node.left) || !isNode(node.right)) return;
  const find: FindCell = (target) => {
    if (target.type === 'Identifier') {
      const name = String(target.name);
      return lookup(scope, name) ?? globalCell(moduleScope(scope), name);
    }
    const place = propertyPlace(target, scope);
    return place === null ? null : cellIn(place.home, place.text);
  };
  flow(facts, node.left, find, scope, { kind: 'expression', node: node.right, scope }, []);
}

/** Fields, methods and constructor parameters that become properties of `this`. */
export function bindClassMember(facts: FileFacts, { node, scope }: Visit): void {
  const home = thisScope(scope);
  if (node.type === 'TSParameterProperty') {
    if (!isNode(node.parameter)) return;
    for (const { target } of readPattern(node.parameter).leaves) {
      const cell = cellIn(home, `this.${String(target.name)}`);
      const base = { kind: 'expression', node: target, scope } as const;
      cell.sources.push({ from: 'flow', base, path: [] });
    }
    return;
  }
  const name = staticKey(node, 'key');
  if (name === null) return;
  const cell = cellIn(home, `this.${name}`);
  const base = isNode(node.value) ? { kind: 'expression', node: node.value, scope } : null;
  const read: FindCell = () => cell;
  flow(facts, node, read, scope, base as Base | null, []);
}
