/** The one shape of syntax tree in the code base: ESTree, as the parser wrapper returns it. */
export interface AstNode {
  readonly type: string;
  readonly start: number;
  readonly end: number;
  readonly loc: { readonly start: { readonly line: number; readonly column: number } };
  readonly [key: string]: unknown;
}

export function isNode(value: unknown): value is AstNode {
  return (
    typeof value === 'object' && value !== null && typeof Reflect.get(value, 'type') === 'string'
  );
}

/** Child nodes in source order of their fields. */
export function* childNodes(node: AstNode): Generator<AstNode> {
  for (const key of Object.keys(node)) {
    const value = node[key];
    if (Array.isArray(value)) {
      for (const item of value) if (isNode(item)) yield item;
    } else if (key !== 'loc' && isNode(value)) yield value;
  }
}

export function nameOf(value: unknown): string | null {
  if (!isNode(value)) return null;
  if (typeof value.name === 'string') return value.name;
  return typeof value.value === 'string' ? value.value : null;
}
