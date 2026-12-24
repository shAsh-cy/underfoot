import { type AstNode, isNode } from './ast.ts';
import { bind, bindAssignment, bindClassMember, propertyCell } from './consumer-bind.ts';
import { type ModuleLinks, readExport } from './consumer-exports.ts';
import { nodesIn, type Pick } from './consumer-pattern.ts';
import { specifierOf } from './consumer-requires.ts';
import {
  type Base,
  type Cell,
  cellIn,
  createScope,
  functionScope,
  lookup,
  type Scope,
  SELF,
} from './consumer-scope.ts';
import { isClass, isFunction, type Visit, walk } from './consumer-walk.ts';
import type { SourceFile } from './model.ts';
import { parseFile } from './parse.ts';

/** A property that destructuring takes out of a value. */
export interface PickFact {
  readonly pick: Pick;
  readonly base: Base;
  readonly path: readonly string[];
}

/** What one file of the user says, whatever package is asked about. */
export interface FileFacts extends ModuleLinks {
  readonly path: string;
  readonly module: Scope;
  /** Nodes that can turn out to be a use, a type reference or an import. */
  readonly visits: Visit[];
  readonly picks: PickFact[];
  /** The scope that each function and class opens. */
  readonly insides: Map<AstNode, Scope>;
  /** What each function returns. */
  readonly results: Map<AstNode, Cell>;
  /** Texts that can be the name of a module. */
  readonly texts: Visit[];
  /** Specifier of each `require` and `import()` call. */
  readonly requires: Map<AstNode, string>;
  readonly calls: Visit[];
  /** Everything that holds values, once the file is read. */
  readonly cells: Cell[];
}

const KEPT = new Set([
  'MemberExpression',
  'ThisExpression',
  'ImportExpression',
  'JSXOpeningElement',
  'ImportDeclaration',
  'ExportNamedDeclaration',
  'ExportAllDeclaration',
  'TSImportEqualsDeclaration',
  'TSTypeReference',
  'TSTypeQuery',
  'TSClassImplements',
  'TSInterfaceHeritage',
  'TSImportType',
]);

function isKept({ node, mode }: Visit): boolean {
  if (mode === 'name') return false;
  return node.type === 'Identifier' ? mode === 'value' : KEPT.has(node.type);
}

function readFunction(facts: FileFacts, { node, scope }: Visit, inside: Scope): void {
  facts.insides.set(node, inside);
  if (isNode(node.id) && node.type === 'FunctionDeclaration') {
    bind(facts, node.id, scope, { kind: 'expression', node, scope }, []);
  }
  for (const pattern of nodesIn(node.params)) {
    if (pattern !== null) bind(facts, pattern, inside, null, []);
  }
  if (isNode(node.id) && node.type === 'FunctionExpression') cellIn(inside, String(node.id.name));
  const result: Cell = { sources: [] };
  facts.results.set(node, result);
  if (node.expression === true && isNode(node.body)) {
    const base = { kind: 'expression', node: node.body, scope: inside } as const;
    result.sources.push({ from: 'flow', base, path: [] });
  }
}

function readClass(facts: FileFacts, { node, scope }: Visit, inside: Scope): void {
  facts.insides.set(node, inside);
  if (!isNode(node.id)) return;
  const home = node.type === 'ClassDeclaration' ? scope : inside;
  bind(facts, node.id, home, { kind: 'expression', node, scope }, []);
}

function readReturn(facts: FileFacts, { node, scope }: Visit): void {
  const result = facts.results.get(functionScope(scope).node);
  if (result === undefined || !isNode(node.argument)) return;
  const base = { kind: 'expression', node: node.argument, scope } as const;
  result.sources.push({ from: 'flow', base, path: [] });
}

function readVariable(facts: FileFacts, { node, scope, parent }: Visit): void {
  if (!isNode(node.id)) return;
  const home = parent?.node.kind === 'var' ? functionScope(scope) : scope;
  const loop = parent?.key === 'left' ? parent.parent?.node : undefined;
  if (loop?.type === 'ForOfStatement' && isNode(loop.right)) {
    bind(facts, node.id, home, { kind: 'expression', node: loop.right, scope }, ['[]']);
  } else {
    const init = isNode(node.init) ? node.init : null;
    const base = init === null ? null : ({ kind: 'expression', node: init, scope } as const);
    bind(facts, node.id, home, base, []);
  }
}

function readCatch(facts: FileFacts, { node }: Visit, inside: Scope): void {
  if (isNode(node.param)) bind(facts, node.param, inside, null, []);
}

/** Enums and namespaces are values of the user and hide an import of the same name. */
function readNamed(_: FileFacts, { node, scope }: Visit): void {
  if (isNode(node.id) && typeof node.id.name === 'string') cellIn(scope, node.id.name);
}

type Reader = (facts: FileFacts, visit: Visit, inside: Scope) => void;

const READERS: ReadonlyMap<string, Reader> = new Map<string, Reader>([
  ['ReturnStatement', readReturn],
  ['VariableDeclarator', readVariable],
  ['CatchClause', readCatch],
  ['TSEnumDeclaration', readNamed],
  ['TSModuleDeclaration', readNamed],
  ['PropertyDefinition', bindClassMember],
  ['MethodDefinition', bindClassMember],
  ['TSParameterProperty', bindClassMember],
  ['CallExpression', (facts, visit) => facts.calls.push(visit)],
  ['NewExpression', (facts, visit) => facts.calls.push(visit)],
]);

function read(facts: FileFacts, visit: Visit, inside: Scope): void {
  if (isKept(visit)) facts.visits.push(visit);
  if (visit.mode === 'type') return;
  if (/^(?:TemplateLiteral|Literal)$/.test(visit.node.type)) facts.texts.push(visit);
  if (isFunction(visit.node)) readFunction(facts, visit, inside);
  else if (isClass(visit.node)) readClass(facts, visit, inside);
  else READERS.get(visit.node.type)?.(facts, visit, inside);
  readExport(facts, visit);
}

/** The functions in this file that an expression can name. */
export function localFunctions(node: AstNode, scope: Scope): readonly AstNode[] {
  if (isFunction(node)) return [node];
  const cell =
    node.type === 'Identifier' ? lookup(scope, String(node.name)) : propertyCell(node, scope);
  return (cell?.sources ?? []).flatMap((source) => {
    if (source.from !== 'flow' || source.path.length > 0) return [];
    const { base } = source;
    return base.kind === 'expression' && isFunction(base.node) ? [base.node] : [];
  });
}

const localFunction = (node: AstNode, scope: Scope): AstNode | null =>
  localFunctions(node, scope)[0] ?? null;

/** Functions in an object, at any depth: `define({ methods: { run() {} } })`. */
function functionsIn(value: AstNode, scope: Scope): readonly AstNode[] {
  const found: AstNode[] = [];
  const queue: (AstNode | null)[] = [value];
  for (let node = queue.pop(); node !== undefined; node = queue.pop()) {
    const own = node === null ? null : localFunction(node, scope);
    if (own !== null) found.push(own);
    else if (node?.type === 'ObjectExpression') queue.push(...nodesIn(node.properties));
    else if (node?.type === 'ArrayExpression') queue.push(...nodesIn(node.elements));
    else if (node?.type === 'Property' && isNode(node.value)) queue.push(node.value);
  }
  return found;
}

/** Lets an object flow into `this` of the functions that a value holds. */
function callOn(facts: FileFacts, value: AstNode, scope: Scope, base: Base): void {
  for (const one of functionsIn(value, scope)) {
    const inside = facts.insides.get(one);
    if (inside !== undefined && one.type !== 'ArrowFunctionExpression') {
      cellIn(inside, SELF).sources.push({ from: 'flow', base, path: [] });
    }
  }
}

/** `thing.run = function () { this.go() }`: the function is called on the object. */
function linkMethod(facts: FileFacts, { node, scope }: Visit): void {
  const { left, right } = node;
  if (!isNode(left) || !isNode(right) || left.type !== 'MemberExpression') return;
  if (isNode(left.object)) {
    callOn(facts, right, scope, { kind: 'expression', node: left.object, scope });
  }
}

/** Lets values flow into the parameters of functions that are written in the same file. */
function linkCall(facts: FileFacts, { node, scope }: Visit): void {
  const callee = isNode(node.callee) ? localFunction(node.callee, scope) : null;
  const parameters = nodesIn(callee?.params);
  const inside = callee === null ? undefined : facts.insides.get(callee);
  nodesIn(node.arguments).forEach((argument, index) => {
    if (argument === null) return;
    const parameter = parameters[index];
    if (isNode(parameter) && inside !== undefined) {
      bind(facts, parameter, inside, { kind: 'expression', node: argument, scope }, []);
    }
    callOn(facts, argument, scope, { kind: 'callback', call: node, scope });
    const handed = localFunction(argument, scope);
    const home = handed === null ? undefined : facts.insides.get(handed);
    if (handed === null || home === undefined) return;
    for (const pattern of nodesIn(handed.params)) {
      if (pattern !== null) bind(facts, pattern, home, { kind: 'callback', call: node, scope }, []);
    }
  });
}

/** Everything that needs all declarations of the file to be known. */
function finish(facts: FileFacts, assignments: readonly Visit[]): void {
  for (const visit of assignments) bindAssignment(facts, visit);
  for (const visit of assignments) linkMethod(facts, visit);
  for (const visit of facts.calls) linkCall(facts, visit);
  for (const visit of [...facts.visits, ...facts.calls]) {
    const specifier = specifierOf(visit);
    if (specifier === null) continue;
    facts.requires.set(visit.node, specifier);
    if (visit.node.type === 'CallExpression') facts.visits.push(visit);
  }
}

/** Parses one file and collects its facts. Null when it cannot be read. */
export function readFacts({ path, text }: SourceFile): FileFacts | null {
  const outcome = parseFile(path, text);
  if (outcome.status === 'failed') return null;
  const module = createScope('module', null, path, outcome.program);
  const facts: FileFacts = {
    path,
    module,
    visits: [],
    picks: [],
    insides: new Map(),
    results: new Map(),
    requires: new Map(),
    calls: [],
    texts: [],
    cells: [],
    exports: new Map(),
    stars: [],
  };
  const assignments: Visit[] = [];
  const scopes = new Set<Scope>([module]);
  const whole = walk(outcome.program, module, (visit, inside) => {
    scopes.add(inside);
    read(facts, visit, inside);
    if (visit.node.type === 'AssignmentExpression') assignments.push(visit);
  });
  if (!whole) return null;
  finish(facts, assignments);
  const cells = new Set([...scopes].flatMap((scope) => [...scope.cells.values()]));
  for (const cell of [...facts.results.values(), ...facts.exports.values()]) cells.add(cell);
  facts.cells.push(...[...cells].filter((cell) => cell.sources.length > 0));
  return facts;
}
