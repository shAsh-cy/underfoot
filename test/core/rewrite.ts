import { transformSync } from 'esbuild';
import { type AstNode, childNodes, nodeAt, nodesAt } from '../../src/core/ast.ts';
import { variableOf } from '../../src/core/marks.ts';
import { hostOf } from '../../src/core/mode.ts';
import type { PackageFiles } from '../../src/core/model.ts';
import { parseFile } from '../../src/core/parse.ts';
import { linkNames } from '../../src/core/scope.ts';

/** Names that the host gives, or that helpers of compilers have. They cannot be changed. */
const FIXED = /^(?:|__.*|arguments|define|exports|module|require|undefined)$/;

/** A node and the one around it. */
type Placed = readonly [node: AstNode, parent: AstNode];

function treeOf(path: string, text: string): AstNode {
  const outcome = parseFile(path, text);
  if (outcome.status === 'failed') throw new Error(`${path}: ${outcome.why}`);
  return outcome.program;
}

/** The parts of a node. In `{ a = 1 }` the word stands for the property as well. */
function partsOf(node: AstNode): readonly Placed[] {
  return [...childNodes(node)].flatMap((child): readonly Placed[] => {
    const name = nodeAt(child, 'left');
    const isBoth = node.shorthand === true && child.type === 'AssignmentPattern' && name !== null;
    return isBoth ? [[name, node], ...partsOf(child).slice(1)] : [[child, node]];
  });
}

function nodesIn(root: AstNode): readonly Placed[] {
  const found: Placed[] = [[root, root]];
  for (const [node] of found) found.push(...partsOf(node));
  return found;
}

/** Names in `export const a` are read by other files. */
function exportedNames(program: AstNode): ReadonlySet<string> {
  const names = nodesAt(program, 'body').flatMap((statement) => {
    const declared = nodeAt(statement, 'declaration');
    if (statement.type !== 'ExportNamedDeclaration' || declared === null) return [];
    return [declared, ...nodesAt(declared, 'declarations')].flatMap(
      (one) => nodeAt(one, 'id') ?? [],
    );
  });
  return new Set(names.map((one) => String(one.name)));
}

const SHORT: Readonly<Record<string, (name: string, other: string) => string>> = {
  Property: (name, other) => `${name}: ${other}`,
  ExportSpecifier: (name, other) => `${other} as ${name}`,
  ImportSpecifier: (name, other) => `${name} as ${other}`,
};

/** True for `{ a }`, `export { a }` and `import { a }`, where one word is both names. */
function isShort([node, parent]: Placed): boolean {
  if (parent.type === 'Property') return parent.shorthand === true;
  const outer = nodeAt(parent, 'exported') ?? nodeAt(parent, 'imported');
  return outer !== null && outer.start === node.start;
}

/** The new text at a name, or null when the name has to stay. */
function newName(placed: Placed, text: string, kept: ReadonlySet<string>): string | null {
  const [node, parent] = placed;
  const name = variableOf(node)?.name ?? '';
  if (FIXED.test(name) || kept.has(name)) return null;
  if (!text.startsWith(name, node.start)) return null;
  if (parent.type === 'ExportSpecifier' && parent.local !== node) return null;
  const write = isShort(placed) ? SHORT[parent.type] : undefined;
  return write?.(name, `${name}$7`) ?? `${name}$7`;
}

/** Gives every variable of a file another name, in the way in which Rollup does it. */
export function renameLocals(path: string, text: string, esm: boolean): string {
  const program = treeOf(path, text);
  const nodes = nodesIn(program);
  linkNames(program, hostOf(text, esm));
  const kept = exportedNames(program);
  const edits = new Map<number, readonly [number, string]>();
  for (const placed of nodes) {
    const by = newName(placed, text, kept);
    const { start } = placed[0];
    const { length } = variableOf(placed[0])?.name ?? '';
    if (by !== null) edits.set(start, [start + length, by]);
  }
  let result = '';
  let at = 0;
  for (const [start, [end, by]] of [...edits].sort((left, right) => left[0] - right[0])) {
    result += text.slice(at, start) + by;
    at = end;
  }
  return result + text.slice(at);
}

/** Puts the function declarations of a file first, the last one at the top. */
export function reorderFunctions(path: string, text: string): string {
  const body = nodesAt(treeOf(path, text), 'body');
  const isFirst = (one: AstNode): boolean => typeof one.directive === 'string';
  const isMoved = (one: AstNode): boolean => one.type === 'FunctionDeclaration';
  const cut = (list: readonly AstNode[]): readonly string[] =>
    list.map((one) => text.slice(one.start, one.end));
  return [
    ...cut(body.filter(isFirst)),
    ...cut(body.filter(isMoved).reverse()),
    ...cut(body.filter((one) => !isFirst(one) && !isMoved(one))),
  ].join('\n');
}

export type Rewrite = (path: string, text: string, esm: boolean) => string;

export const reformat: Rewrite = (_, text) => transformSync(text, { minify: false }).code;

/** The same package with every JavaScript file written in another way. */
export function rewritten(pack: PackageFiles, rewrite: Rewrite): PackageFiles {
  const esm = pack.manifest.type === 'module';
  const files = [...pack.files].map(([path, text]): readonly [string, string] => {
    const isEsm = path.endsWith('.mjs') || (esm && !path.endsWith('.cjs'));
    return [path, /\.[cm]?js$/.test(path) ? rewrite(path, text, isEsm) : text];
  });
  return { ...pack, version: `${pack.version}-other`, files: new Map(files) };
}
