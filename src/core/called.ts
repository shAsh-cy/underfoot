import { type AstNode, nodeAt, nodesAt, staticKey } from './ast.ts';
import { isHolder } from './holders.ts';
import { infoOf } from './marks.ts';
import { isMaker } from './members.ts';
import type { FunctionInfo, ParamSource } from './program.ts';
import { unwrap } from './shapes.ts';
import { valuesOf } from './values.ts';
import type { World } from './world.ts';

/** Members of a function that call it with its arguments behind the value of `this`. */
const CALLERS = new Set(['call', 'apply', 'bind']);

/** The place of the value that a function gets as `this`. */
export const THIS_PLACE = -1;

/** The place that stands for every argument, for `arguments`. */
export const EVERY_PLACE = -2;

/** The parameter that an argument fills. Null when any of them can get it. */
export type Place = number | null;

/** Code of the packages that a call runs. */
export interface Called {
  readonly infos: readonly FunctionInfo[];
  /** One place for each argument. */
  readonly places: readonly Place[];
}

/** What a class or function gets its arguments with, or null when that is not known. */
export function receiving(world: World, call: AstNode): readonly FunctionInfo[] | null {
  const callee = nodeAt(call, 'callee');
  const infos = (callee === null ? [] : valuesOf(world, callee)).map((value) => {
    if (!isHolder(value) || value.node === null) return null;
    if (value.kind === 'class') return value.classInfo?.construct?.info ?? null;
    return value.kind === 'function' ? infoOf(value.node) : null;
  });
  const known = infos.filter((info) => info !== null);
  return known.length === infos.length && known.length > 0 ? known : null;
}

/** After `...list` nobody can count. */
function placesOf(args: readonly AstNode[], first: number): readonly Place[] {
  const spread = args.findIndex(({ type }) => type === 'SpreadElement');
  return args.map((_, index) => (spread >= 0 && index >= spread ? null : index + first));
}

/** How a call goes through a member of the function that it means, as in `add.call(a, b)`. */
function callerOf(world: World, call: AstNode): string | null {
  const callee = nodeAt(call, 'callee');
  const member = callee === null ? null : unwrap(callee);
  const object = member?.type === 'MemberExpression' ? nodeAt(member, 'object') : null;
  const name = member === null || object === null ? null : staticKey(member, 'property');
  if (object === null || name === null || !CALLERS.has(name)) return null;
  return valuesOf(world, object).some(isMaker) ? name : null;
}

/** The known code behind a call, and where each argument goes. */
export function calledBy(world: World, call: AstNode): Called | null {
  const infos = receiving(world, call);
  if (infos === null) return null;
  const args = nodesAt(call, 'arguments');
  const caller = callerOf(world, call);
  if (caller === null) return { infos, places: placesOf(args, 0) };
  const places = placesOf(args, THIS_PLACE);
  if (caller !== 'apply') return { infos, places };
  return { infos, places: places.map((place) => (place === THIS_PLACE ? place : null)) };
}

/** True when the argument at this place can be in a parameter. `...rest` gets all that follow. */
export function isGivenAt({ info, index }: ParamSource, place: Place): boolean {
  if (place === THIS_PLACE) return false;
  if (place === null || index === EVERY_PLACE || place === index) return true;
  return place > index && nodesAt(info.node, 'params')[index]?.type === 'RestElement';
}

/** What the module-level calls of a function give to one of its parameters. */
export const boundTo = (source: ParamSource): readonly AstNode[] =>
  source.info.calls.flatMap((args) => {
    const places = placesOf(args, 0);
    return args.filter((_, index) => isGivenAt(source, places[index] ?? null));
  });
