import { type AstNode, isNode, nameOf } from './ast.ts';
import { type Context, contextOf } from './consumer-context.ts';
import { along } from './consumer-evaluate.ts';
import { importedName } from './consumer-exports.ts';
import type { FileFacts } from './consumer-facts.ts';
import { isClosedClass } from './consumer-fields.ts';
import { lookOf } from './consumer-looks.ts';
import {
  behind,
  each,
  isSkipped,
  memberOf,
  NOTHING,
  type Run,
  type Values,
} from './consumer-members.ts';
import { codeName } from './consumer-name.ts';
import { nodesIn, staticKey } from './consumer-pattern.ts';
import { literalText } from './consumer-requires.ts';
import { type Cell, lookup } from './consumer-scope.ts';
import { awaited, type Entry, type Outcome } from './consumer-values.ts';
import { isInjected, type Visit } from './consumer-walk.ts';
import type { ImportMode, Use } from './model.ts';
import { type DerivedUse, looking, withMethod } from './ways.ts';

/**
 * What makes a property of plain data a use. A read that stands alone as a statement is only
 * written for its effect, as in `expect(x).to.be.true`.
 */
const COUNTED: ReadonlySet<Context> = new Set(['call', 'nothing']);

const TYPE_NAMES: ReadonlyMap<string, string> = new Map([
  ['TSTypeReference', 'typeName'],
  ['TSTypeQuery', 'exprName'],
  ['TSClassImplements', 'expression'],
  ['TSInterfaceHeritage', 'expression'],
]);

/** Fields that hold the name in a type or an element. */
const NAMING: ReadonlyMap<string, string> = new Map([...TYPE_NAMES, ['JSXOpeningElement', 'name']]);

export interface Emitter {
  readonly packageName: string;
  readonly run: Run;
  readonly facts: FileFacts;
  /** Null when a specifier does not mean the package. Otherwise the specifier to report. */
  readonly inPackage: (from: string, specifier: string) => string | null;
  readonly uses: Use[];
  readonly typeUses: Use[];
  /** Places that are only looked at, under a name that is no use to show. */
  readonly looks: Use[];
}

type Part = Pick<Use, 'use' | 'name' | 'members' | 'memberOnValue'> &
  Pick<Entry, 'specifier' | 'mode' | 'method'>;

export function useAt(file: string, { loc }: AstNode, part: Part): Use {
  const { specifier, mode, members, use, name, memberOnValue } = part;
  const { line, column } = loc.start;
  const plain = {
    file,
    line,
    column,
    name,
    use,
    specifier,
    mode,
    members,
    memberOnValue,
  };
  return withMethod(plain, part.method);
}

const entriesIn = (values: Values): readonly Entry[] =>
  values.map(awaited).filter((value) => value.kind === 'entry');

/** Which list a name belongs to. Null when the code around it only gives it another name. */
function listFor(emitter: Emitter, { node, scope }: Visit, context: Context): Use[] | null {
  const loads = node.type === 'CallExpression' || node.type === 'ImportExpression';
  if (context === 'test' || context === 'type') return emitter.typeUses;
  if (context === 'export') return loads ? emitter.looks : emitter.uses;
  if (context === 'field') return isClosedClass(emitter.facts, scope) ? null : emitter.uses;
  return context === 'call' || context === 'read' ? emitter.uses : null;
}

/** A name that stands for a place in the package. */
function emitEntries(emitter: Emitter, visit: Visit, values: Values): void {
  if (entriesIn(values).length === 0) return;
  const { node } = visit;
  const context = contextOf(visit);
  const list = listFor(emitter, visit, context);
  const part = {
    name: codeName(node),
    memberOnValue: null,
    use: context === 'call' ? 'call' : 'read',
  } as const;
  for (const value of values) {
    const entry = awaited(value);
    if (entry.kind !== 'entry') continue;
    list?.push(useAt(emitter.facts.path, node, { ...entry, ...part }));
    const look = lookOf(visit, context, value, entry);
    const looks = look?.isMember === true ? emitter.uses : emitter.looks;
    if (look !== null)
      looks.push(looking(useAt(emitter.facts.path, node, { ...look.entry, ...part })));
  }
}

function emitMember(emitter: Emitter, key: AstNode, text: string, from: Outcome, name: string) {
  const part = {
    ...from.origin,
    name: text,
    memberOnValue: name,
    use: 'member',
  } as const;
  const use: DerivedUse = { ...useAt(emitter.facts.path, key, part), ways: from.ways };
  emitter.uses.push(use);
}

/** A property that is used on something that came out of the package. */
function emitProperty(emitter: Emitter, visit: Visit, object: AstNode, property: AstNode): void {
  const { run } = emitter;
  const { node, scope } = visit;
  const name = node.type === 'MemberExpression' ? staticKey(node, 'property') : nameOf(property);
  if (name === null || isSkipped(name)) return;
  for (const value of run.evaluate(object, scope)) {
    const from = behind(run, value, name);
    if (from === null || (from.data && !COUNTED.has(contextOf(visit)))) continue;
    emitMember(emitter, property, codeName(node), from, name);
  }
}

function emitPicks(emitter: Emitter): void {
  const { run, facts } = emitter;
  for (const { pick, base, path } of facts.picks) {
    for (const value of along(run, base, path)) {
      const from = behind(run, value, pick.name);
      if (from !== null && !from.data) emitMember(emitter, pick.key, pick.name, from, pick.name);
    }
  }
}

function emitElement(emitter: Emitter, { node, scope }: Visit): void {
  const { name } = node;
  if (!isNode(name)) return;
  /** A lower case tag is an element of the page, even when a variable has the same name. */
  if (name.type === 'JSXIdentifier' && /^[a-z]/.test(String(name.name))) return;
  for (const { specifier, mode, members } of entriesIn(emitter.run.evaluate(name, scope))) {
    const part = { specifier, mode, members, name: codeName(name), memberOnValue: null };
    emitter.uses.push(useAt(emitter.facts.path, name, { ...part, use: 'element' }));
  }
  if (!isNode(name.object) || !isNode(name.property)) return;
  const visit: Visit = { node: name, parent: null, key: 'name', mode: 'value', scope };
  emitProperty(emitter, visit, name.object, name.property);
}

function emitType(emitter: Emitter, visit: Visit): void {
  const { node, scope } = visit;
  const target = node[TYPE_NAMES.get(node.type) ?? ''];
  if (!isNode(target)) return;
  for (const { specifier, mode, members } of entriesIn(emitter.run.evaluate(target, scope))) {
    const part = { specifier, mode, members, name: codeName(target), memberOnValue: null };
    const list = isInjected(visit) ? emitter.uses : emitter.typeUses;
    list.push(useAt(emitter.facts.path, node, { ...part, use: 'read' }));
  }
}

/** The import line itself: what loading the package runs. */
function emitLoad(emitter: Emitter, node: AstNode, specifier: string, mode: ImportMode): void {
  const part = { specifier, mode, members: [], name: specifier, memberOnValue: null } as const;
  emitter.uses.push(useAt(emitter.facts.path, node, { ...part, use: 'import' }));
}

function emitImportedNames(emitter: Emitter, { node }: Visit, specifier: string): void {
  for (const one of nodesIn(node.specifiers)) {
    if (one === null) continue;
    const name = node.type === 'ImportDeclaration' ? importedName(one) : nameOf(one.local);
    if (name === null || name === '*') continue;
    const part = { specifier, mode: 'import', members: [name], name, memberOnValue: null } as const;
    emitter.typeUses.push(useAt(emitter.facts.path, one, { ...part, use: 'import' }));
    const handsOn = node.type === 'ExportNamedDeclaration' && !isTypeOnly(node, one);
    if (handsOn) emitter.uses.push(useAt(emitter.facts.path, one, { ...part, use: 'read' }));
  }
}

const isTypeOnly = (node: AstNode, one: AstNode): boolean =>
  [node.importKind, node.exportKind, one.importKind, one.exportKind].includes('type');

/** First name of `a.b.c`. */
function firstName(node: unknown): string {
  let root = node;
  while (isNode(root) && isNode(root.left ?? root.object)) root = root.left ?? root.object;
  return nameOf(root) ?? '';
}

/** Cells that the file names as a value and as a type. */
function namedCells({ visits }: FileFacts): { values: Set<Cell>; types: Set<Cell> } {
  const cells = { values: new Set<Cell>(), types: new Set<Cell>() };
  for (const visit of visits) {
    const { node, scope } = visit;
    const field = isInjected(visit) ? undefined : TYPE_NAMES.get(node.type);
    const named = NAMING.get(node.type) ?? null;
    const cell = lookup(scope, firstName(named === null ? node : node[named]));
    if (cell !== null) (field === undefined ? cells.values : cells.types).add(cell);
  }
  return cells;
}

/** TypeScript leaves out an import whose names are used as types only. */
function isErased(facts: FileFacts, node: AstNode): boolean {
  const specifiers = nodesIn(node.specifiers).filter((one) => one !== null);
  if (node.importKind === 'type' || node.exportKind === 'type') return true;
  if (specifiers.length === 0) return false;
  if (specifiers.every((one) => isTypeOnly(node, one))) return true;
  if (node.type !== 'ImportDeclaration' || !/\.[cm]?tsx?$/.test(facts.path)) return false;
  const { values, types } = namedCells(facts);
  return specifiers.every((one) => {
    const cell = facts.module.cells.get(nameOf(one.local) ?? '');
    return cell !== undefined && types.has(cell) && !values.has(cell);
  });
}

function emitModule(emitter: Emitter, visit: Visit): void {
  const { facts } = emitter;
  const { node } = visit;
  const reference = isNode(node.moduleReference) ? node.moduleReference.expression : node.source;
  const written = literalText(reference);
  const specifier = written === null ? null : emitter.inPackage(facts.path, written);
  if (specifier === null) return;
  emitImportedNames(emitter, visit, specifier);
  if (isErased(facts, node)) return;
  emitLoad(emitter, node, specifier, isNode(node.moduleReference) ? 'require' : 'import');
}

/** `import('p').Name` in a type. */
function emitImportType(emitter: Emitter, { node }: Visit): void {
  const specifier = emitter.inPackage(emitter.facts.path, literalText(node.source) ?? '');
  const name = nameOf(node.qualifier);
  if (specifier === null || name === null) return;
  const part = { specifier, mode: 'import', members: [name], name, memberOnValue: null } as const;
  emitter.typeUses.push(useAt(emitter.facts.path, node, { ...part, use: 'read' }));
}

/** Something in the package that is written to. A place of the user that holds it is no use. */
function target({ run }: Emitter, { node, scope }: Visit): Values {
  const name = staticKey(node, 'property');
  if (name === null || !isNode(node.object)) return NOTHING;
  return each(run.evaluate(node.object, scope), (value) =>
    value.kind === 'entry' ? memberOf(run, value, name) : NOTHING,
  );
}

function emitValue(emitter: Emitter, visit: Visit): void {
  const { run, facts } = emitter;
  const { node, scope } = visit;
  const written = facts.requires.get(node);
  const specifier = written === undefined ? null : emitter.inPackage(facts.path, written);
  if (specifier !== null) {
    emitLoad(emitter, node, specifier, node.type === 'CallExpression' ? 'require' : 'import');
  }
  if (node.type === 'MemberExpression' && isNode(node.object) && isNode(node.property)) {
    emitProperty(emitter, visit, node.object, node.property);
  }
  emitEntries(
    emitter,
    visit,
    visit.mode === 'pattern' ? target(emitter, visit) : run.evaluate(node, scope),
  );
}

/** Reports every place where one file enters the package. */
export function emitFile(emitter: Emitter): void {
  for (const visit of emitter.facts.visits) {
    const { type } = visit.node;
    if (TYPE_NAMES.has(type)) emitType(emitter, visit);
    else if (type === 'TSImportType') emitImportType(emitter, visit);
    else if (type === 'JSXOpeningElement') emitElement(emitter, visit);
    else if (/^(?:Import|Export|TSImportEquals)\w*Declaration$/.test(type))
      emitModule(emitter, visit);
    else emitValue(emitter, visit);
  }
  emitPicks(emitter);
}
