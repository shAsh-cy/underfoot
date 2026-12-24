import { type AstNode, isNode, nameOf } from './ast.ts';
import { ANY } from './consumer-scope.ts';

/** One name or property that a pattern writes to. */
export interface Leaf {
  readonly target: AstNode;
  readonly path: readonly string[];
  readonly fallbacks: readonly Fallback[];
}

/** What stands in for a value that is missing, and the way from there to the name. */
export interface Fallback {
  readonly node: AstNode;
  readonly path: readonly string[];
}

/** One property that a pattern reads. */
export interface Pick {
  readonly key: AstNode;
  readonly name: string;
  /** Way from the whole value to the object that has the property. */
  readonly path: readonly string[];
  readonly fallbacks: readonly Fallback[];
}

export interface PatternParts {
  readonly leaves: readonly Leaf[];
  readonly picks: readonly Pick[];
  /** Type that the code states for the whole value. */
  readonly annotation: AstNode | null;
}

export const nodesIn = (value: unknown): readonly (AstNode | null)[] =>
  Array.isArray(value) ? value.map((item: unknown) => (isNode(item) ? item : null)) : [];

/** Name of a property when it is written down: `a.b`, `a['b']`, `{ b }`. */
export function staticKey(node: AstNode, key: 'property' | 'key'): string | null {
  const inner = node[key];
  if (!isNode(inner)) return null;
  if (inner.type === 'PrivateIdentifier') return `#${String(inner.name)}`;
  if (node.computed !== true) return nameOf(inner) ?? numberText(inner);
  return inner.type === 'Literal' ? (nameOf(inner) ?? numberText(inner)) : null;
}

const numberText = (node: AstNode): string | null =>
  typeof node.value === 'number' ? String(node.value) : null;

interface Pending {
  readonly pattern: AstNode;
  readonly path: readonly string[];
  readonly fallbacks: readonly Fallback[];
}

/** One step down, for the value and for everything that can stand in for it. */
const down = (pattern: AstNode, { path, fallbacks }: Pending, name: string): Pending => ({
  pattern,
  path: [...path, name],
  fallbacks: fallbacks.map((one) => ({ ...one, path: [...one.path, name] })),
});

export function annotationOf(node: AstNode): AstNode | null {
  const { typeAnnotation } = node;
  if (!isNode(typeAnnotation)) {
    const inner = node.left ?? node.parameter;
    return isNode(inner) && node.type !== 'MemberExpression' ? annotationOf(inner) : null;
  }
  return isNode(typeAnnotation.typeAnnotation) ? typeAnnotation.typeAnnotation : null;
}

function openObject(pending: Pending, picks: Pick[]): readonly Pending[] {
  const { path, fallbacks } = pending;
  return nodesIn(pending.pattern.properties).flatMap((property) => {
    if (property === null) return [];
    if (property.type === 'RestElement') return [{ pattern: property, path, fallbacks }];
    const name = staticKey(property, 'key');
    if (!isNode(property.value)) return [];
    if (name === null) return [down(property.value, pending, ANY)];
    if (isNode(property.key)) picks.push({ key: property.key, name, path, fallbacks });
    return [down(property.value, pending, name)];
  });
}

const withFallback = (known: readonly Fallback[], node: unknown): readonly Fallback[] =>
  isNode(node) ? [...known, { node, path: [] }] : known;

/** One level down, or null when the pattern is a name or a property. */
function open(pending: Pending, picks: Pick[]): readonly Pending[] | null {
  const { pattern, path, fallbacks } = pending;
  const inner = (node: unknown, fallback: unknown = null): readonly Pending[] =>
    isNode(node) ? [{ pattern: node, path, fallbacks: withFallback(fallbacks, fallback) }] : [];
  switch (pattern.type) {
    case 'ObjectPattern':
      return openObject(pending, picks);
    case 'ArrayPattern':
      return nodesIn(pattern.elements).flatMap((element, index) =>
        element === null ? [] : [down(element, pending, String(index))],
      );
    case 'AssignmentPattern':
      return inner(pattern.left, pattern.right);
    case 'RestElement':
      return inner(pattern.argument);
    case 'TSParameterProperty':
      return inner(pattern.parameter);
    default:
      return null;
  }
}

/** Takes a declaration or assignment target apart. */
export function readPattern(pattern: AstNode): PatternParts {
  const leaves: Leaf[] = [];
  const picks: Pick[] = [];
  const queue: Pending[] = [{ pattern, path: [], fallbacks: [] }];
  for (let pending = queue.pop(); pending !== undefined; pending = queue.pop()) {
    const inner = open(pending, picks);
    if (inner !== null) queue.push(...inner);
    else {
      const { pattern: target, path, fallbacks } = pending;
      leaves.push({ target, path, fallbacks });
    }
  }
  return { leaves, picks, annotation: annotationOf(pattern) };
}
