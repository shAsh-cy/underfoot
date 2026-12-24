import { type AstNode, nodeAt, nodesAt, staticKey } from './ast.ts';
import type { Definition } from './holders.ts';
import { unwrap } from './shapes.ts';

/** What `Object.defineProperty` says about a member apart from its value. */
const FLAGS = ['enumerable', 'configurable', 'writable'] as const;

/** `true` and `!0`. Null for a flag that the code works out. */
function truthOf(written: AstNode): boolean | null {
  const node = unwrap(written);
  if (node.type === 'Literal') return Boolean(node.value);
  const inner =
    node.type === 'UnaryExpression' && node.operator === '!' ? nodeAt(node, 'argument') : null;
  const truth = inner === null ? null : truthOf(inner);
  return truth === null ? null : !truth;
}

/** A flag that is not written is off. Null when the description takes parts from elsewhere. */
function flagIn(description: AstNode, flag: string): boolean | null {
  const properties = nodesAt(description, 'properties');
  if (properties.some((one) => staticKey(one, 'key') === null)) return null;
  const value = properties.find((one) => staticKey(one, 'key') === flag);
  const node = value === undefined ? null : nodeAt(value, 'value');
  return node === null ? false : truthOf(node);
}

const hasValue = (description: AstNode): boolean =>
  nodesAt(description, 'properties').some((one) => staticKey(one, 'key') === 'value');

/**
 * True when a member is described with other flags than before, so that `Object.keys` leaves it out
 * or a write to it fails. Both versions have to describe it once and with literals. Compilers write
 * the same export as `exports.a = b` or with a description, and those two are not told apart.
 */
export function hasOtherFlags(old: readonly Definition[], now: readonly Definition[]): boolean {
  const [was, is] = [old[0]?.description, now[0]?.description];
  if (was === undefined || is === undefined || old.length + now.length > 2) return false;
  return FLAGS.some((flag) => {
    // A getter has no such flag.
    if (flag === 'writable' && !(hasValue(was) && hasValue(is))) return false;
    const [before, after] = [flagIn(was, flag), flagIn(is, flag)];
    return before !== null && after !== null && before !== after;
  });
}
