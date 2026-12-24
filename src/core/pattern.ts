import { type AstNode, isNode, nodeAt, nodesAt, staticKey } from './ast.ts';
import type { Source } from './program.ts';

/** Stands for a member whose name is not fixed, and for the rest of a list or object. */
export const ANY = '*';

interface Part {
  readonly node: AstNode;
  readonly path: readonly string[];
}

export interface Pattern {
  readonly names: { readonly node: AstNode; readonly source: Source }[];
  /** Default values, computed keys and member targets, which are code that runs. */
  readonly evaluated: AstNode[];
  /** `[a, b]`, which asks its value for an iterator. */
  readonly lists: AstNode[];
  /** `a.b` in `[a.b] = c`, with the way to its value. */
  readonly members: Part[];
  /** `a` in `{ a: b }`, each of which reads a member. */
  readonly properties: AstNode[];
}

type Step = (part: Part, pattern: Pattern) => readonly Part[];

const restPart = (node: AstNode, path: readonly string[]): readonly Part[] => {
  const target = nodeAt(node, 'argument');
  return target === null ? [] : [{ node: target, path: [...path, ANY] }];
};

const objectParts: Step = ({ node, path }, pattern) =>
  nodesAt(node, 'properties').flatMap((property) => {
    if (property.type === 'RestElement') return restPart(property, path);
    const value = nodeAt(property, 'value');
    const key = nodeAt(property, 'key');
    if (property.computed === true && key !== null) pattern.evaluated.push(key);
    if (value === null) return [];
    pattern.properties.push(property);
    return [{ node: value, path: [...path, staticKey(property, 'key') ?? ANY] }];
  });

const listParts: Step = ({ node, path }, pattern) => {
  pattern.lists.push(node);
  const elements: readonly unknown[] = Array.isArray(node.elements) ? node.elements : [];
  return elements.flatMap((one, index) => {
    if (!isNode(one)) return [];
    if (one.type === 'RestElement') return restPart(one, path);
    return [{ node: one, path: [...path, String(index)] }];
  });
};

const defaultParts: Step = ({ node, path }, pattern) => {
  const target = nodeAt(node, 'left');
  const fallback = nodeAt(node, 'right');
  if (target === null || fallback === null) return [];
  pattern.evaluated.push(fallback);
  if (target.type === 'Identifier') {
    pattern.names.push({ node: target, source: { from: 'value', node: fallback, path: [] } });
  }
  return [{ node: target, path }];
};

const STEPS: Readonly<Record<string, Step>> = {
  ObjectPattern: objectParts,
  ArrayPattern: listParts,
  AssignmentPattern: defaultParts,
  RestElement: ({ node, path }) => restPart(node, path),
};

/** Names bound by a declaration, parameter or assignment, each with the way to its value. */
export function spreadPattern(
  root: AstNode,
  sourceAt: (path: readonly string[]) => Source,
): Pattern {
  const pattern: Pattern = { names: [], evaluated: [], lists: [], members: [], properties: [] };
  const work: Part[] = [{ node: root, path: [] }];
  for (let part = work.pop(); part !== undefined; part = work.pop()) {
    const step = STEPS[part.node.type];
    if (step !== undefined) work.push(...[...step(part, pattern)].reverse());
    else if (part.node.type === 'Identifier') {
      pattern.names.push({ node: part.node, source: sourceAt(part.path) });
    } else {
      if (part.node.type === 'MemberExpression') pattern.members.push(part);
      pattern.evaluated.push(part.node);
    }
  }
  return pattern;
}

/** The expression `value.a.b` for the path `a`, `b`, which is not in the source. */
export function partOf(value: AstNode, path: readonly string[]): AstNode {
  const { start, end, loc } = value;
  return path.reduce<AstNode>((object, name) => {
    const element = object.type === 'ArrayExpression' ? nodesAt(object, 'elements')[+name] : null;
    if (isNode(element) && nodesAt(object, 'elements').every(isElement)) return element;
    const property = { type: 'Identifier', name, start, end, loc };
    return { type: 'MemberExpression', object, property, computed: false, start, end, loc };
  }, value);
}

const isElement = ({ type }: AstNode): boolean => type !== 'SpreadElement';
