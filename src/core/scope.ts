import {
  type AstNode,
  isFunction,
  isNode,
  nameOf,
  nodeAt,
  nodesAt,
  pushChildren,
  textOf,
  walkTree,
} from './ast.ts';
import {
  declare,
  openScope,
  type Pass,
  type Visit,
  visitAssignment,
  visitCatch,
  visitClass,
  visitDeclaration,
  visitField,
  visitFunction,
  visitLoop,
  visitUpdate,
} from './declare.ts';
import { markHome, markSite, markVariable, variableOf } from './marks.ts';
import { type ChoicePlace, type Host, settleChoice } from './mode.ts';
import type { RequireSite, Scope, Variable } from './program.ts';
import { wrappedBody } from './shapes.ts';

/** Names that a CommonJS module finds without declaring them. */
const HOST_NAMES = ['exports', 'module', 'require'];

/** What the functions around the modules of a bundle get, in this order. */
const WRAPPED_NAMES = ['exports', 'module'];

export interface ScopedFile {
  readonly root: Scope;
  readonly sites: readonly RequireSite[];
}

const visitBlock: Visit = (_, node, scope, push) => pushChildren(node, openScope(scope, {}), push);

/** What the host calls the thing that a name stands for, or null for a name of the file. */
function hostName({ host, root, wrapped }: Pass, scope: Scope, name: string): string | null {
  const variable = lookup(scope, name);
  const [source, more] = variable?.sources ?? [];
  if (source !== undefined) {
    const isGiven = source.from === 'param' && wrapped.has(source.info.node) && more === undefined;
    return isGiven ? (WRAPPED_NAMES[source.index] ?? null) : null;
  }
  const isFree = variable === null ? name === 'define' : isHosted(variable, root);
  return isFree && host.isPlain ? name : null;
}

const isHosted = ({ scope, name }: Variable, root: Scope): boolean =>
  scope === root && HOST_NAMES.includes(name);

/** Only what runs is read, so that a minified build next to the readable one is not opened. */
const visitChoice: Visit = (pass, node, scope, push) => {
  const ask = (name: string): string | null => {
    const host = hostName(pass, scope, name);
    pass.asked.push({ name, scope, host });
    return host;
  };
  const place: ChoicePlace = { host: pass.host, isTop: scope.home === null, hostName: ask };
  const live = settleChoice(place, node);
  if (live === null) pushChildren(node, scope, push);
  else for (const one of live) push(one, scope);
};

const visitReturn: Visit = (_, node, scope, push) => {
  const value = nodeAt(node, 'argument');
  if (value === null) return;
  scope.info?.returns.push(value);
  push(value, scope);
};

const visitReference: Visit = (pass, node, scope) => {
  if (node.name === 'arguments') {
    for (let at = scope.info; at !== null; at = at.parent) {
      at.usesArguments = true;
      if (at.node.type !== 'ArrowFunctionExpression') break;
    }
  }
  pass.references.push({ node, scope });
};

/** At the top of a CommonJS module `this` is `exports`. */
const visitThis: Visit = ({ root }, node, scope) => {
  markHome(node, scope.home);
  const exported = scope.home === null ? root.names.get('exports') : undefined;
  if (exported?.scope === root && node.type === 'ThisExpression') markVariable(node, exported);
};

function addSite(
  pass: Pass,
  node: AstNode,
  from: AstNode | null,
  scope: Scope,
): RequireSite | null {
  const specifier = textOf(from);
  if (specifier === null) return null;
  const mode = node.type === 'CallExpression' ? 'require' : 'import';
  const site: RequireSite = { specifier, mode, info: scope.info, line: node.loc.start.line };
  pass.sites.push(site);
  markSite(node, site);
  return site;
}

const REQUIRE = new Set(['require', '__require']);

/** `load('./a')` in a function that got `require` under another name. */
function mayRequire(node: AstNode, scope: Scope): boolean {
  if (scope.info === null || scope.info.parent !== null) return false;
  return /^\.\.?\//.test(textOf(nodesAt(node, 'arguments')[0] ?? null) ?? '');
}

const visitCall: Visit = (pass, node, scope, push) => {
  const callee = nodeAt(node, 'callee');
  if (callee?.type === 'Identifier') {
    const first = nodesAt(node, 'arguments')[0] ?? null;
    const wrapped = wrappedBody(node);
    if (wrapped !== null) pass.wrapped.add(wrapped);
    if (REQUIRE.has(String(callee.name))) addSite(pass, node, first, scope);
    else if (mayRequire(node, scope)) pass.renamed.push({ node, scope });
  }
  pushChildren(node, scope, push);
};

function addRenamed(pass: Pass): void {
  for (const { node, scope } of pass.renamed) {
    const variable = variableOf(nodeAt(node, 'callee') ?? node);
    if (variable?.sources.length !== 1 || variable.sources[0]?.from !== 'param') continue;
    addSite(pass, node, nodesAt(node, 'arguments')[0] ?? null, scope);
  }
}

const visitDynamicImport: Visit = (pass, node, scope, push) => {
  addSite(pass, node, nodeAt(node, 'source'), scope);
  pushChildren(node, scope, push);
};

const visitImport: Visit = (pass, node, scope) => {
  const site = addSite(pass, node, nodeAt(node, 'source'), scope);
  if (site === null) return;
  for (const one of nodesAt(node, 'specifiers')) {
    const local = nodeAt(one, 'local');
    if (local === null) continue;
    const plain = one.type === 'ImportNamespaceSpecifier' ? '*' : 'default';
    const name = nameOf(one.imported) ?? plain;
    markVariable(local, declare(scope, nameOf(local) ?? '', { from: 'import', site, name }));
  }
};

const visitExport: Visit = (pass, node, scope, push) => {
  if (isNode(node.source)) addSite(pass, node, node.source, scope);
  else pushChildren(node, scope, push);
};

/** `<div />` with a small letter is an element of the page and no name. */
const visitJsxName: Visit = (pass, node, scope) => {
  if (!/^[a-z]/.test(String(node.name))) pass.references.push({ node, scope });
};

/** Turns `a.b` of `<a.b />` into the expression that it stands for. */
const visitJsxMember: Visit = (_, node, scope, push) => {
  const object = nodeAt(node, 'object');
  if (object?.type === 'JSXIdentifier') {
    Object.assign(object, { type: object.name === 'this' ? 'ThisExpression' : 'Identifier' });
  }
  Object.assign(node, { type: 'MemberExpression', computed: false });
  Object.assign(nodeAt(node, 'property') ?? {}, { type: 'Identifier' });
  push(node, scope);
};

const VISITS: Readonly<Record<string, Visit>> = {
  AssignmentExpression: visitAssignment,
  BlockStatement: visitBlock,
  CallExpression: visitCall,
  CatchClause: visitCatch,
  ClassDeclaration: visitClass,
  ClassExpression: visitClass,
  ConditionalExpression: visitChoice,
  ExportAllDeclaration: visitExport,
  ExportNamedDeclaration: visitExport,
  ForInStatement: visitLoop,
  ForOfStatement: visitLoop,
  ForStatement: visitBlock,
  Identifier: visitReference,
  IfStatement: visitChoice,
  ImportDeclaration: visitImport,
  ImportExpression: visitDynamicImport,
  JSXIdentifier: visitJsxName,
  JSXMemberExpression: visitJsxMember,
  LogicalExpression: visitChoice,
  PropertyDefinition: visitField,
  AccessorProperty: visitField,
  ReturnStatement: visitReturn,
  StaticBlock: visitField,
  Super: visitThis,
  SwitchStatement: visitBlock,
  ThisExpression: visitThis,
  UpdateExpression: visitUpdate,
  VariableDeclaration: visitDeclaration,
};

export function lookup(scope: Scope, name: string): Variable | null {
  for (let at: Scope | null = scope; at !== null; at = at.parent) {
    const found = at.names.get(name);
    if (found !== undefined) return found;
  }
  return null;
}

/** Links every name in a file to its declaration. Names that stay free are not marked. */
export function linkNames(program: AstNode, host: Host): ScopedFile {
  const root: { -readonly [Key in keyof Scope]: Scope[Key] | null } = {
    parent: null,
    names: new Map(),
    info: null,
    home: null,
    owner: null,
    hoist: null,
  };
  root.hoist = root as Scope;
  const scope = root as Scope;
  if (!host.esm) for (const name of HOST_NAMES) declare(scope, name, null);
  const pass: Pass = {
    host,
    root: scope,
    references: [],
    renamed: [],
    assigned: [],
    sites: [],
    asked: [],
    wrapped: new Set(),
  };
  walkTree<Scope>(program, scope, (node, at, push) => {
    const visit = isFunction(node) ? visitFunction : VISITS[node.type];
    if (visit === undefined) pushChildren(node, at, push);
    else visit(pass, node, at, push);
  });
  // A declaration can stand below the choice that asked for its name.
  const isOther = (one: Pass['asked'][number]): boolean =>
    hostName(pass, one.scope, one.name) !== one.host;
  if (host.isPlain && pass.asked.some(isOther)) {
    return linkNames(program, { ...host, isPlain: false });
  }
  for (const { node, scope: at } of pass.references) {
    const variable = lookup(at, nameOf(node) ?? '');
    if (variable === null) continue;
    markVariable(node, variable);
    if (at.info !== variable.scope.info) variable.isCaptured = true;
  }
  addRenamed(pass);
  for (const { node, source } of pass.assigned) variableOf(node)?.sources.push(source);
  return { root: scope, sites: pass.sites };
}
