import { type AstNode, isNode, nameOf } from './ast.ts';
import type { FileFacts } from './consumer-facts.ts';
import { nodesIn, readPattern } from './consumer-pattern.ts';
import { type Cell, cellIn } from './consumer-scope.ts';
import type { Visit } from './consumer-walk.ts';
import type { ImportMode } from './model.ts';

/** How a file is tied to other modules. */
export interface ModuleLinks {
  readonly exports: Map<string, Cell>;
  /** Specifiers of `export * from`. */
  readonly stars: string[];
}

function sourceOf(node: AstNode): string | null {
  return isNode(node.source) && typeof node.source.value === 'string' ? node.source.value : null;
}

const imported = (specifier: string, name: string, mode: ImportMode = 'import'): Cell => ({
  sources: [{ from: 'import', specifier, imported: name, mode }],
});

/** Name that an import specifier takes from the other module. */
export function importedName(node: AstNode): string {
  if (node.type === 'ImportDefaultSpecifier') return 'default';
  return node.type === 'ImportSpecifier' ? (nameOf(node.imported) ?? '*') : '*';
}

function readImport(facts: FileFacts, { node }: Visit): void {
  const specifier = sourceOf(node);
  if (specifier === null) return;
  for (const one of nodesIn(node.specifiers)) {
    const local = one === null ? null : nameOf(one.local);
    if (one === null || local === null) continue;
    cellIn(facts.module, local).sources.push(...imported(specifier, importedName(one)).sources);
  }
}

/** `import a = require('p')` and `import b = a.c`. */
function readImportEquals(_: FileFacts, { node, scope }: Visit): void {
  const { moduleReference: target } = node;
  const name = nameOf(node.id);
  if (name === null || !isNode(target)) return;
  const cell = cellIn(scope, name);
  if (target.type !== 'TSExternalModuleReference') {
    const base = { kind: 'expression', node: target, scope } as const;
    cell.sources.push({ from: 'flow', base, path: [] });
  } else if (isNode(target.expression) && typeof target.expression.value === 'string') {
    cell.sources.push(...imported(target.expression.value, '*', 'require').sources);
  }
}

function declaredNames(declaration: AstNode): readonly string[] {
  const targets =
    declaration.type === 'VariableDeclaration'
      ? nodesIn(declaration.declarations).flatMap((one) =>
          isNode(one?.id) ? readPattern(one.id).leaves.map((leaf) => leaf.target) : [],
        )
      : [declaration.id];
  return targets.map(nameOf).filter((name) => name !== null);
}

function readNamedExport(facts: FileFacts, { node }: Visit): void {
  const specifier = sourceOf(node);
  for (const one of nodesIn(node.specifiers)) {
    const local = nameOf(one?.local);
    const name = nameOf(one?.exported);
    if (local === null || name === null) continue;
    const cell = specifier === null ? cellIn(facts.module, local) : imported(specifier, local);
    facts.exports.set(name, cell);
  }
  if (!isNode(node.declaration)) return;
  for (const name of declaredNames(node.declaration)) {
    facts.exports.set(name, cellIn(facts.module, name));
  }
}

function readStar(facts: FileFacts, { node }: Visit): void {
  const specifier = sourceOf(node);
  const name = nameOf(node.exported);
  if (specifier === null) return;
  if (name === null) facts.stars.push(specifier);
  else facts.exports.set(name, imported(specifier, '*'));
}

function readValue(cell: Cell, value: unknown, { scope }: Visit): void {
  if (!isNode(value)) return;
  const base = { kind: 'expression', node: value, scope } as const;
  cell.sources.push({ from: 'flow', base, path: [] });
}

function readDefault(facts: FileFacts, visit: Visit): void {
  const cell: Cell = { sources: [] };
  readValue(cell, visit.node.declaration, visit);
  facts.exports.set('default', cell);
}

function readExportAssignment(facts: FileFacts, visit: Visit): void {
  readValue(cellIn(facts.module, 'module.exports'), visit.node.expression, visit);
}

type Reader = (facts: FileFacts, visit: Visit) => void;

const READERS: ReadonlyMap<string, Reader> = new Map<string, Reader>([
  ['ImportDeclaration', readImport],
  ['TSImportEqualsDeclaration', readImportEquals],
  ['ExportNamedDeclaration', readNamedExport],
  ['ExportAllDeclaration', readStar],
  ['ExportDefaultDeclaration', readDefault],
  ['TSExportAssignment', readExportAssignment],
]);

export function readExport(facts: FileFacts, visit: Visit): void {
  READERS.get(visit.node.type)?.(facts, visit);
}
