import { type AstNode, childNodes, isNode, nameOf } from './ast.ts';
import type { PackageFiles } from './model.ts';
import { parseFile } from './parse.ts';

/** A function known only by its name. This is the crude graph the real engine must beat. */
export interface NamedFunction {
  readonly name: string;
  readonly file: string;
  readonly line: number;
  readonly text: string;
  readonly mentions: ReadonlySet<string>;
}

const FUNCTIONS = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression']);

function assignedName(parent: AstNode | null): string | null {
  if (parent === null) return null;
  if (parent.type === 'VariableDeclarator') return nameOf(parent.id);
  if (parent.type === 'AssignmentExpression' && isNode(parent.left)) {
    return nameOf(parent.left) ?? nameOf(parent.left.property);
  }
  return nameOf(parent.key);
}

function mentionsOf(node: AstNode, into: Set<string>): Set<string> {
  const name = node.type === 'Identifier' ? nameOf(node) : null;
  if (name !== null) into.add(name);
  for (const child of childNodes(node)) mentionsOf(child, into);
  return into;
}

function collect(
  file: string,
  source: string,
  node: AstNode,
  parent: AstNode | null,
  into: NamedFunction[],
): void {
  if (FUNCTIONS.has(node.type)) {
    into.push({
      name: nameOf(node.id) ?? assignedName(parent) ?? `anonymous:${node.loc.start.line}`,
      file,
      line: node.loc.start.line,
      text: source.slice(node.start, node.end).replace(/\s+/g, ' '),
      mentions: mentionsOf(node, new Set()),
    });
  }
  for (const child of childNodes(node)) collect(file, source, child, node, into);
}

const SCRIPT = /\.[cm]?js$/;

export function namedFunctions(pack: PackageFiles): readonly NamedFunction[] {
  const found: NamedFunction[] = [];
  for (const [file, source] of pack.files) {
    if (!SCRIPT.test(file) || file.includes('.min.')) continue;
    const outcome = parseFile(file, source);
    if (outcome.status === 'parsed') collect(file, source, outcome.program, null, found);
  }
  return found;
}

/** Functions of the new version whose text has no equal in the old one. */
export function changedFunctions(
  before: readonly NamedFunction[],
  after: readonly NamedFunction[],
): readonly NamedFunction[] {
  const known = new Set(before.map((one) => `${one.file}#${one.name} ${one.text}`));
  const existed = new Set(before.map((one) => `${one.file}#${one.name}`));
  return after.filter(
    (one) =>
      existed.has(`${one.file}#${one.name}`) && !known.has(`${one.file}#${one.name} ${one.text}`),
  );
}

type Chain = readonly NamedFunction[];

/** Every chain one step longer, through names not seen before. */
function lengthen(
  chain: Chain,
  byName: ReadonlyMap<string, Chain>,
  seen: Set<string>,
): readonly Chain[] {
  const names = [...(chain.at(-1)?.mentions ?? [])].filter((name) => !seen.has(name));
  for (const name of names) seen.add(name);
  return names.flatMap((name) => (byName.get(name) ?? []).map((one) => [...chain, one]));
}

/** Shortest chain of names from a start name to one of the targets, or null. */
export function chainByName(
  all: Chain,
  start: string,
  targets: ReadonlySet<NamedFunction>,
): Chain | null {
  const byName = Map.groupBy(all, (one) => one.name);
  const seen = new Set<string>([start]);
  let level: readonly Chain[] = (byName.get(start) ?? []).map((one) => [one]);
  while (level.length > 0) {
    const hit = level.find((chain) => chain.some((one) => targets.has(one)));
    if (hit !== undefined) return hit;
    level = level.flatMap((chain) => lengthen(chain, byName, seen));
  }
  return null;
}
