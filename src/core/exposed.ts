import type { AstNode } from './ast.ts';
import type { Bill } from './bill.ts';
import { isHolder } from './holders.ts';
import { allMembers, holdersBehind } from './members.ts';
import { valuesOf } from './values.ts';

/**
 * Notes that a value goes to a place where its readers do not know what it is. They find the
 * members of an exported object by their names from then on, and those of the objects inside.
 */
export function exposeValue({ charging }: Bill, node: AstNode): void {
  const { world, exposed } = charging;
  const pending = valuesOf(world, node).filter(isHolder);
  for (const one of pending) {
    const isTable = one.kind === 'object' || one.kind === 'module';
    if (!isTable || exposed.has(one)) continue;
    exposed.add(one);
    pending.push(...[...holdersBehind(world, one)].filter(isHolder));
    for (const { value } of allMembers(world, one)) {
      pending.push(...valuesOf(world, value).filter(isHolder));
    }
  }
}
