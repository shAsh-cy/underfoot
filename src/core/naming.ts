import { type AstNode, isClass, isFunction } from './ast.ts';
import { infoOf, variableOf } from './marks.ts';
import type { Source, Variable } from './program.ts';
import { calledLiteral, isAlias, isNamespace, unwrap } from './shapes.ts';

export const isCode = (node: AstNode): boolean => isFunction(node) || isClass(node);

const MOST_CALLS = 5;

/** What `(() => { return a.b; })()` gives, when the body was read as code of the module. */
export function returnedBy(call: AstNode): readonly AstNode[] | null {
  const literal = calledLiteral(call)?.literal ?? null;
  const info = literal === null ? null : infoOf(literal);
  return info?.frame?.kind === 'inline' && info.returns.length > 0 ? info.returns : null;
}

/** True when a variable only gives a name to a function, a class or something from elsewhere. */
export function isNamed(written: AstNode, depth = 0): boolean {
  const node = unwrap(written);
  if (isCode(node) || isAlias(node)) return true;
  const returns = depth < MOST_CALLS ? returnedBy(node) : null;
  return returns?.every((one) => isNamed(one, depth + 1)) ?? false;
}

/** What a function that wraps a module gets for a parameter. */
export function boundArguments(source: Source): readonly AstNode[] | null {
  if (source.from !== 'param' || source.info.frame === null || source.path.length > 0) return null;
  return source.info.calls.flatMap((args) => args[source.index] ?? []);
}

/** True for a variable that gets another value after its module was loaded. */
export const isChanging = ({ writers }: Variable): boolean =>
  writers.some(({ by }) => by.kind !== 'load');

/** `const first = level` keeps the value that `level` has at that time. */
export const isCopy = ({ sources }: Variable): boolean =>
  sources.some((one) => {
    const copied = one.from === 'value' ? variableOf(unwrap(one.node)) : null;
    return copied !== null && isChanging(copied);
  });

/** True for a variable that only gives another name to something that exists elsewhere. */
export function isNameOnly({ sources }: Variable): boolean {
  return (
    sources.length > 0 &&
    sources.every((one) => {
      if (one.from === 'value') return isNamed(one.node);
      if (one.from === 'param') return one.info.frame !== null;
      return !['data', 'element', 'key', 'unknown'].includes(one.from);
    })
  );
}

/** True for a member of a module: `import * as a` and `a.b` mean the same as `import { b }`. */
export function isModuleMember(object: AstNode): boolean {
  const variable = object.type === 'Identifier' ? variableOf(object) : null;
  return variable === null
    ? isNamespace(object)
    : variable.sources.length === 1 && holdsModule(variable);
}

function holdsModule(variable: Variable): boolean {
  const { scope } = variable;
  if (scope.info !== null && scope.info.frame === null) return false;
  const source = variable.sources[0];
  if (source?.from === 'import') return source.name === '*';
  return source?.from === 'value' && source.path.length === 0 && isNamespace(source.node);
}
