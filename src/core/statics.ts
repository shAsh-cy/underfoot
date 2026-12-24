import { bodyChange, type Difference, lineOf } from './compare.ts';
import type { Definition, Holder } from './holders.ts';
import { holders } from './makers.ts';
import { unitOfMaker } from './members.ts';
import type { Sides } from './same.ts';

const isAssigned = ({ isWritten, isChosen }: Definition): boolean =>
  isWritten === true && isChosen !== true;

/**
 * Members that are assigned to a class or a function, in the order of the source. Those that stand
 * in the class itself are left out, because compilers move them.
 */
const assignedTo = ({ members }: Holder): readonly string[] =>
  [...members].flatMap(([name, [only, more]]) =>
    only !== undefined && more === undefined && isAssigned(only) ? [name] : [],
  );

/** Classes and functions whose own members code lists, and finds in another order than before. */
export function compareStatics(
  { before, pairs }: Sides,
  whole: ReadonlySet<Holder>,
): readonly Difference[] {
  const holderIn = holders(before);
  return [...whole].flatMap((holder) => {
    const now = holder.kind === 'instance' ? null : unitOfMaker(holder);
    const old = now === null ? undefined : pairs.before.get(now);
    const earlier = old === undefined ? null : holderIn(old);
    if (now === null || old === undefined || earlier === null) return [];
    const [was, is] = [assignedTo(earlier), assignedTo(holder)];
    const kept = was.filter((name) => is.includes(name));
    const order = is.filter((name) => was.includes(name));
    if (kept.join('\n') === order.join('\n')) return [];
    return [bodyChange(old, now, lineOf(undefined, old), lineOf(undefined, now))];
  });
}
