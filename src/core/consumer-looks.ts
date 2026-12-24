import type { Context } from './consumer-context.ts';
import type { Entry, Value } from './consumer-values.ts';
import type { Visit } from './consumer-walk.ts';
import { HAS_INSTANCE, THEN } from './ways.ts';

export interface Look {
  readonly entry: Entry;
  /** False for a name that is no property where it stands, so that it is no use to show. */
  readonly isMember: boolean;
}

const withMember = (entry: Entry, name: string): Entry => ({
  ...entry,
  members: [...entry.members, name],
});

/** `await thing` calls `then` when the thing is an object of the package that has one. */
const isWaitedFor = ({ parent, key }: Visit, value: Value): boolean =>
  parent?.node.type === 'AwaitExpression' && key === 'argument' && value.kind === 'entry';

/** What runs although code only looks at a place: a getter, or the method that a check calls. */
export function lookOf(visit: Visit, context: Context, value: Value, entry: Entry): Look | null {
  const { node, parent, key } = visit;
  const isMember = node.type === 'MemberExpression' && entry.members.length > 0;
  if (isWaitedFor(visit, value)) return { entry: withMember(entry, THEN), isMember: false };
  if (context !== 'test' && context !== 'nothing') return null;
  if (key === 'right' && parent?.node.operator === 'instanceof') {
    return { entry: withMember(entry, HAS_INSTANCE), isMember };
  }
  return entry.members.length > 0 ? { entry, isMember } : null;
}
