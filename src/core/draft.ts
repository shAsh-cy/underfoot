import type { AstNode, Push } from './ast.ts';
import type { FileUnit, Variable } from './program.ts';

/**
 * A place in a unit whose meaning depends on other code. `name`: a free name, or a member of a
 * module, which counts as a name. `member`: any other member. `inner`: a function or class that is
 * a unit of its own.
 */
export interface Link {
  readonly to: 'name' | 'member' | 'inner';
  readonly node: AstNode;
}

/** Code without comments, positions, quotes, parentheses and local names. */
export interface Canonical {
  readonly tokens: readonly string[];
  /** The syntax behind each token. */
  readonly nodes: readonly AstNode[];
  readonly links: ReadonlyMap<number, Link>;
  /** Own variables, in the order of first use. */
  readonly locals: readonly Variable[];
  /** Methods that are called without their object: `(0, a.b)()`. */
  readonly detached: ReadonlySet<AstNode>;
}

export interface Draft {
  readonly unit: FileUnit;
  readonly claimed: ReadonlySet<AstNode>;
  readonly root: AstNode;
  readonly tokens: string[];
  readonly nodes: AstNode[];
  readonly links: Map<number, Link>;
  readonly locals: Map<Variable, number>;
  readonly detached: Set<AstNode>;
  /** Labels of loops, in the order of first use. */
  readonly labels: Map<string, number>;
  /** Writes `a.b` like a member of a module when nothing declares `a`. */
  readonly isLoose: boolean;
}

export type Write = (draft: Draft, node: AstNode, push: Push<null>) => void;

export function put(
  draft: Draft,
  token: string,
  node: AstNode,
  link: Link['to'] | null = null,
): void {
  if (link !== null) draft.links.set(draft.tokens.length, { to: link, node });
  draft.tokens.push(token);
  draft.nodes.push(node);
}

/**
 * Closes a list. Without it, the length would have to stand before the list, and a new statement
 * at the end would show as a difference in the first line.
 */
const endOf = (around: AstNode, list: readonly AstNode[]): AstNode => ({
  type: 'End',
  start: around.end,
  end: around.end,
  loc: (list.at(-1) ?? around).loc,
});

/** Pushes the items of a list and its end. */
export function pushList(around: AstNode, list: readonly AstNode[], push: Push<null>): void {
  for (const one of list) push(one, null);
  push(endOf(around, list), null);
}
