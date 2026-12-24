/**
 * The published baseline: a graph that joins functions by name only. Two functions are joined
 * when the text of one contains an identifier with the name of the other, wherever both are in
 * the package. It has no scopes, no imports and no idea which file is loaded, so it also reads
 * test files and second builds that a package ships. It is kept as it was first measured. Do not
 * improve it: the engine is compared with it.
 */
import { type AstNode, childNodes, isNode, nameOf } from '../../src/core/ast.ts';
import type { PackageFiles } from '../../src/core/model.ts';
import { parseFile } from '../../src/core/parse.ts';

export interface NamedFunction {
  readonly name: string;
  readonly file: string;
  readonly line: number;
  readonly start: number;
  readonly end: number;
  /** Source text with white space folded. Comments count as a change. */
  readonly text: string;
  readonly mentions: ReadonlySet<string>;
}

const FUNCTIONS = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression']);
const SCRIPT = /\.[cm]?js$/;

function assignedName(parent: AstNode | null): string | null {
  if (parent === null) return null;
  if (parent.type === 'VariableDeclarator') return nameOf(parent.id);
  if (parent.type === 'AssignmentExpression' && isNode(parent.left)) {
    return nameOf(parent.left) ?? nameOf(parent.left.property);
  }
  return nameOf(parent.key);
}

/** Every identifier below a node, nested functions included. */
export function mentionsOf(root: AstNode): ReadonlySet<string> {
  const names = new Set<string>();
  const open = [root];
  for (let node = open.pop(); node !== undefined; node = open.pop()) {
    if (node.type === 'Identifier' && typeof node.name === 'string') names.add(node.name);
    for (const child of childNodes(node)) open.push(child);
  }
  return names;
}

function* functionsIn(
  file: string,
  source: string,
  node: AstNode,
  parent: AstNode | null,
): Generator<NamedFunction> {
  if (FUNCTIONS.has(node.type)) {
    yield {
      name: nameOf(node.id) ?? assignedName(parent) ?? `anonymous:${node.loc.start.line}`,
      file,
      line: node.loc.start.line,
      start: node.start,
      end: node.end,
      text: source.slice(node.start, node.end).replace(/\s+/g, ' '),
      mentions: mentionsOf(node),
    };
  }
  for (const child of childNodes(node)) yield* functionsIn(file, source, child, node);
}

export const isReadable = (file: string): boolean => SCRIPT.test(file) && !file.includes('.min.');

export function namedFunctions(pack: PackageFiles): readonly NamedFunction[] {
  const found: NamedFunction[] = [];
  for (const [file, source] of pack.files) {
    if (!isReadable(file)) continue;
    const outcome = parseFile(file, source);
    if (outcome.status !== 'parsed') continue;
    for (const one of functionsIn(file, source, outcome.program, null)) found.push(one);
  }
  return found;
}

const placeOf = (one: NamedFunction): string => `${one.file}#${one.name}`;

/** Functions of the new version whose text has no equal under the same name in the same file. */
export function changedFunctions(
  before: readonly NamedFunction[],
  after: readonly NamedFunction[],
): readonly NamedFunction[] {
  const texts = new Map<string, Set<string>>();
  for (const one of before) {
    const known = texts.get(placeOf(one)) ?? new Set();
    texts.set(placeOf(one), known.add(one.text));
  }
  return after.filter((one) => texts.get(placeOf(one))?.has(one.text) === false);
}

/** Every name from which some chain of names leads to one of the targets. */
export function reachingNames(
  all: readonly NamedFunction[],
  targets: readonly NamedFunction[],
): ReadonlySet<string> {
  const mentionedBy = new Map<string, Set<string>>();
  for (const one of all) {
    for (const name of one.mentions) {
      mentionedBy.set(name, (mentionedBy.get(name) ?? new Set()).add(one.name));
    }
  }
  const reaching = new Set(targets.map((one) => one.name));
  for (const name of reaching) {
    for (const caller of mentionedBy.get(name) ?? []) reaching.add(caller);
  }
  return reaching;
}
