import type { AstNode } from './ast.ts';
import type { FileUnit, FunctionInfo, Home, RequireSite, Variable } from './program.ts';

/**
 * What the passes learn about a node. It is kept on the node, because a map with an entry for
 * every name costs about as much time as parsing.
 */
interface Marks {
  variable?: Variable;
  info?: FunctionInfo;
  home?: { readonly of: Home };
  site?: RequireSite;
  live?: readonly AstNode[] | null;
  opens?: 'platform';
}

const marksOf = (node: AstNode): Marks => node as unknown as Marks;

export const variableOf = (node: AstNode): Variable | null => marksOf(node).variable ?? null;
export const infoOf = (node: AstNode): FunctionInfo | null => marksOf(node).info ?? null;
/** The unit of a function, or null for anything else. */
export const unitOfCode = (node: AstNode | null): FileUnit | null =>
  node === null ? null : (infoOf(node)?.unit ?? null);

export const homeOf = (node: AstNode): Home => marksOf(node).home?.of ?? null;
export const siteOf = (node: AstNode): RequireSite | null => marksOf(node).site ?? null;
export const liveOf = (node: AstNode): readonly AstNode[] | null => marksOf(node).live ?? null;

export function markVariable(node: AstNode, variable: Variable): void {
  marksOf(node).variable = variable;
}
export function markInfo(node: AstNode, info: FunctionInfo): void {
  marksOf(node).info = info;
}
export function markHome(node: AstNode, home: Home): void {
  marksOf(node).home = { of: home };
}
export function markLive(node: AstNode, live: readonly AstNode[] | null): void {
  marksOf(node).live = live;
}
/** Notes that a call of this function opens a module of Node, so it brings in nothing unread. */
export function markPlatform(callee: AstNode): void {
  marksOf(callee).opens = 'platform';
}
export const opensPlatform = (callee: AstNode): boolean => marksOf(callee).opens !== undefined;

export function markSite(node: AstNode, site: RequireSite): void {
  marksOf(node).site = site;
}
