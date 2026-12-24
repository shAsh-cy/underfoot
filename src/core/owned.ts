import { type AstNode, nodeAt, staticKey } from './ast.ts';
import { boundTo } from './called.ts';
import { homeOf, variableOf } from './marks.ts';
import type { ModuleShape, ParamSource, Source, Variable } from './program.ts';
import { rootOf, unwrap } from './shapes.ts';

/** True for a variable that lives as long as the module does. */
export function isModuleLevel(variable: Variable): boolean {
  const { info } = variable.scope;
  return info === null || info.frame !== null;
}

/** True for a variable that is still there when the code that declares it has run. */
export const isLasting = (variable: Variable): boolean =>
  variable.isCaptured || isModuleLevel(variable);

/** The first operand of `Foo || (Foo = {})`, which is how compiled enums name their object. */
const baseOf = (node: AstNode): AstNode =>
  node.type === 'LogicalExpression' ? (nodeAt(node, 'left') ?? node) : node;

/** Arguments bound to a parameter of code that runs as part of the module. */
function argumentsOf(variable: Variable): readonly AstNode[] | null {
  const source = variable.sources[0];
  if (source?.from !== 'param' || source.path.length > 0) return null;
  return boundTo(source).map(baseOf);
}

/** The module-level variable behind a name, through the parameters of inlined functions. */
export function ownerOf(node: AstNode): Variable | null {
  let at: AstNode | undefined = node;
  for (let steps = 0; steps < 10 && at !== undefined; steps += 1) {
    const variable = variableOf(at);
    if (variable === null || !isModuleLevel(variable)) return null;
    const bound = argumentsOf(variable);
    if (bound === null) return variable;
    at = bound[0];
  }
  return null;
}

/** True when members written on this value are found again by readers inside the package. */
export function isOwnValue(node: AstNode): boolean {
  const root = rootOf(node);
  if (root.type === 'ObjectExpression') return true;
  if (root.type === 'AssignmentExpression' && root.operator === '=') {
    const left = nodeAt(root, 'left');
    return left !== null && isOwnValue(left);
  }
  const variable = ownerOf(root);
  if (variable === null) return false;
  return variable.sources.every(
    (source) => source.from !== 'import' || source.site.specifier.startsWith('.'),
  );
}

type Host = Extract<Source, { from: 'host' }>;

/** What a name stands for when it is only ever set once: `b` after `var a = b`. */
function onlyValue(node: AstNode): AstNode | null {
  const [only, more] = variableOf(node)?.sources ?? [];
  if (more !== undefined || only === undefined) return null;
  if (only.from === 'param') return only.path.length === 0 ? onlyArgument(only) : null;
  return only.from === 'value' && only.path.length === 0 ? only.node : null;
}

function onlyArgument({ info, index }: ParamSource): AstNode | null {
  const [args, more] = info.calls;
  const argument = more === undefined ? args?.[index] : undefined;
  return argument === undefined ? null : unwrap(argument);
}

/** What `this` is in `(function () { ... }).call(exports)`. */
function receiverOf(node: AstNode): AstNode | null {
  const receiver = homeOf(node)?.info?.receiver;
  return receiver?.on === 'value' ? receiver.node : null;
}

/** `exports` and `module`, also behind `var a = typeof module == 'object' && module`. */
function hostOf(node: AstNode | null): Host | null {
  let at = node;
  for (let steps = 0; steps < 10 && at !== null; steps += 1) {
    const host = variableOf(at)?.sources.find((one) => one.from === 'host');
    if (host !== undefined) return host;
    if (at.type === 'ThisExpression') {
      at = receiverOf(at);
      continue;
    }
    const isGuard = at.type === 'LogicalExpression' && at.operator === '&&';
    at = isGuard ? nodeAt(at, 'right') : onlyValue(at);
  }
  return null;
}

/** The module whose exported value this expression stands for: `exports` or `module.exports`. */
export function exportedBy(node: AstNode): ModuleShape | null {
  const isMember = node.type === 'MemberExpression' && staticKey(node, 'property') === 'exports';
  const host = hostOf(isMember ? nodeAt(node, 'object') : node);
  if (host === null) return null;
  return host.name === (isMember ? 'module' : 'exports') ? host.module : null;
}
