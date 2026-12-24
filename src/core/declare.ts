import { type AstNode, nameOf, nodeAt, nodesAt, type Push, pushChildren } from './ast.ts';
import { markInfo, markVariable } from './marks.ts';
import type { Host } from './mode.ts';
import { type Pattern, spreadPattern } from './pattern.ts';
import type { FunctionInfo, Home, RequireSite, Scope, Source, Variable } from './program.ts';

interface Assigned {
  readonly node: AstNode;
  readonly source: Source;
}

/** What one pass over a file collects before names can be looked up. */
export interface Pass {
  readonly host: Host;
  readonly root: Scope;
  readonly references: { readonly node: AstNode; readonly scope: Scope }[];
  /** Calls that load a file when their callee turns out to be a parameter. */
  readonly renamed: { readonly node: AstNode; readonly scope: Scope }[];
  readonly assigned: Assigned[];
  readonly sites: RequireSite[];
  /** Names that a choice asked for, with what they stood for by then. */
  readonly asked: { readonly name: string; readonly scope: Scope; readonly host: string | null }[];
  /** Functions around the modules of a bundle. They get `exports` and `module`. */
  readonly wrapped: Set<AstNode>;
}

export type Visit = (pass: Pass, node: AstNode, scope: Scope, push: Push<Scope>) => void;

export function openScope(parent: Scope, change: Partial<Scope>): Scope {
  return { ...parent, parent, names: new Map(), ...change };
}

/** A scope that also takes `var` and function declarations. */
function openHoist(parent: Scope, info: FunctionInfo | null, home: Home): Scope {
  const scope: { -readonly [Key in keyof Scope]: Scope[Key] } = {
    parent,
    names: new Map(),
    info,
    home,
    owner: parent.owner,
    hoist: parent,
  };
  scope.hoist = scope;
  return scope;
}

export function declare(scope: Scope, name: string, source: Source | null): Variable {
  const known = scope.names.get(name);
  const variable = known ?? {
    name,
    scope,
    sources: [],
    writers: [],
    isCaptured: false,
    unit: null,
  };
  if (known === undefined) scope.names.set(name, variable);
  if (source !== null) variable.sources.push(source);
  return variable;
}

function declarePattern(
  pattern: Pattern,
  scope: Scope,
  inner: Scope,
  push: Push<Scope>,
  isDeclaration: boolean,
): void {
  for (const { node, source } of pattern.names) {
    markVariable(node, declare(scope, nameOf(node) ?? '', isDeclaration ? source : null));
  }
  for (const node of pattern.evaluated) push(node, inner);
}

export const visitFunction: Visit = (_, node, scope, push) => {
  const info: FunctionInfo = {
    node,
    parent: scope.info,
    returns: [],
    calls: [],
    usesArguments: false,
    over: null,
    frame: null,
    unit: null,
    receiver: null,
    accessor: null,
  };
  markInfo(node, info);
  const isArrow = node.type === 'ArrowFunctionExpression';
  const id = nodeAt(node, 'id');
  const isNamed = id !== null && node.type !== 'FunctionDeclaration';
  // A variable inside can have the name that a function expression has for itself.
  const outer = isNamed ? openScope(scope, {}) : scope;
  if (id !== null) {
    const holder = isNamed ? outer : scope.hoist;
    markVariable(id, declare(holder, nameOf(id) ?? '', { from: 'function', node }));
  }
  const inner = openHoist(outer, info, isArrow ? scope.home : { info, member: null });
  nodesAt(node, 'params').forEach((param, index) => {
    const pattern = spreadPattern(param, (path) => ({ from: 'param', info, index, path }));
    declarePattern(pattern, inner, inner, push, true);
  });
  const body = nodeAt(node, 'body');
  if (body === null) return;
  if (body.type === 'BlockStatement') pushChildren(body, inner, push);
  else {
    info.returns.push(body);
    push(body, inner);
  }
};

export const visitClass: Visit = (_, node, scope, push) => {
  const inner = openScope(scope, { owner: node });
  const id = nodeAt(node, 'id');
  if (id !== null) {
    const holder = node.type === 'ClassDeclaration' ? scope : inner;
    markVariable(id, declare(holder, nameOf(id) ?? '', { from: 'class', node }));
  }
  const base = nodeAt(node, 'superClass');
  if (base !== null) push(base, inner);
  const body = nodeAt(node, 'body');
  if (body !== null) pushChildren(body, inner, push);
};

export const visitField: Visit = (_, node, scope, push) => {
  const home: Home = { info: null, member: node, owner: scope.owner ?? node };
  if (node.type === 'StaticBlock') {
    pushChildren(node, openHoist(scope, scope.info, home), push);
    return;
  }
  const key = nodeAt(node, 'key');
  if (key !== null && node.computed === true) push(key, scope);
  const value = nodeAt(node, 'value');
  if (value !== null) push(value, openScope(scope, { home }));
};

export const visitDeclaration: Visit = (_, node, scope, push) => {
  const holder = node.kind === 'var' ? scope.hoist : scope;
  for (const one of nodesAt(node, 'declarations')) {
    const id = nodeAt(one, 'id');
    const init = nodeAt(one, 'init');
    if (id === null) continue;
    const pattern = spreadPattern(id, (path) =>
      init === null ? { from: 'data', node: null } : { from: 'value', node: init, path },
    );
    declarePattern(pattern, holder, scope, push, init !== null);
    if (init !== null) push(init, scope);
  }
};

/** `for (const a of b)` and `for (a in b)`. */
export const visitLoop: Visit = (pass, node, scope, push) => {
  const inner = openScope(scope, {});
  const left = nodeAt(node, 'left');
  const right = nodeAt(node, 'right');
  const body = nodeAt(node, 'body');
  if (left === null || right === null) return;
  const from = node.type === 'ForInStatement' ? 'key' : 'element';
  const declared = left.type === 'VariableDeclaration';
  const target = declared ? nodeAt(nodesAt(left, 'declarations')[0] ?? left, 'id') : left;
  if (target !== null) {
    const pattern = spreadPattern(target, (path) => ({ from, node: right, path }));
    if (declared) {
      declarePattern(pattern, left.kind === 'var' ? inner.hoist : inner, inner, push, true);
    } else assignPattern(pass, pattern, inner, push);
  }
  push(right, scope);
  if (body !== null) push(body, inner);
};

function assignPattern(pass: Pass, pattern: Pattern, scope: Scope, push: Push<Scope>): void {
  for (const { node, source } of pattern.names) {
    pass.references.push({ node, scope });
    pass.assigned.push({ node, source });
  }
  for (const node of pattern.evaluated) push(node, scope);
}

const PLAIN_ASSIGNMENTS = new Set(['=', '||=', '&&=', '??=']);

export const visitAssignment: Visit = (pass, node, scope, push) => {
  const left = nodeAt(node, 'left');
  const right = nodeAt(node, 'right');
  if (left === null || right === null) return;
  const isPlain = PLAIN_ASSIGNMENTS.has(String(node.operator));
  const pattern = spreadPattern(left, (path) =>
    isPlain ? { from: 'value', node: right, path } : { from: 'data', node: right },
  );
  assignPattern(pass, pattern, scope, push);
  push(right, scope);
};

export const visitUpdate: Visit = (pass, node, scope, push) => {
  const target = nodeAt(node, 'argument');
  if (target?.type === 'Identifier') {
    pass.assigned.push({ node: target, source: { from: 'data', node: null } });
  }
  pushChildren(node, scope, push);
};

export const visitCatch: Visit = (_, node, scope, push) => {
  const inner = openScope(scope, {});
  const param = nodeAt(node, 'param');
  if (param !== null) {
    declarePattern(
      spreadPattern(param, () => ({ from: 'unknown' })),
      inner,
      inner,
      push,
      true,
    );
  }
  const body = nodeAt(node, 'body');
  if (body !== null) push(body, inner);
};
