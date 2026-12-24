import { type AstNode, nodeAt, nodesAt } from './ast.ts';
import type { Bill, Use } from './bill.ts';
import { chargeDefinition, chargeValue, noteFillers, PASSING } from './charge.ts';
import { isHolder } from './holders.ts';
import { literalOf } from './keys.ts';
import { siteOf } from './marks.ts';
import { chargeSite } from './outcome.ts';
import type { ModuleShape } from './program.ts';
import type { Grade } from './result.ts';
import { isInterop, unwrap } from './shapes.ts';
import { valuesOf } from './values.ts';

/**
 * What `module.exports = value` stores. The code that made the value counts like the first value
 * of a variable does. When only a member is used and the value is known, what counts is what the
 * code was given and can have kept. The rest of it ran when the module was loaded.
 */
export function chargeAssigned(bill: Bill, module: ModuleShape, grade: Grade, use: Use): void {
  const { world } = bill.charging;
  if (module.isChosen) bill.setters.add(module.load);
  for (const value of module.assigned) {
    noteFillers(bill, value);
    if (use === 'base' && valuesOf(world, value).some(isHolder)) chargeParts(bill, value, 0);
    else {
      const unit = world.dataUnits.get(value) ?? null;
      chargeDefinition(bill, { value, unit, accessor: null }, grade, use);
    }
  }
}

const MOST_CALLS = 10;

/** Charges `b` for `a = make(b)`, and `b` and `c` for `a = make(b).add(c)`. */
function chargeParts(bill: Bill, written: AstNode, depth: number): void {
  const node = literalOf(unwrap(written));
  if (node === null || depth > MOST_CALLS) return;
  for (const field of PASSING[node.type] ?? []) {
    const part = nodeAt(node, field);
    if (part !== null) chargeParts(bill, part, depth + 1);
  }
  if (siteOf(node) !== null) chargeSite(bill, node, 'name', 'base');
  else if (node.type === 'CallExpression' || node.type === 'NewExpression') {
    chargeArguments(bill, node, depth + 1);
  }
}

function chargeArguments(bill: Bill, call: AstNode, depth: number): void {
  const callee = nodeAt(call, 'callee');
  if (callee === null) return;
  const makers = valuesOf(bill.charging.world, callee);
  // `Object.freeze(a)` and `__toESM(a)` keep nothing of their own.
  const isPlain = isInterop(call) || makers.every(({ kind }) => kind === 'builtin');
  const results = new Set(valuesOf(bill.charging.world, call).filter(isHolder));
  // `a = fill({})` gives the object itself back, and the use says which of its members count.
  const isResult = (node: AstNode): boolean =>
    valuesOf(bill.charging.world, node).some((one) => isHolder(one) && results.has(one));
  for (const one of nodesAt(call, 'arguments')) {
    if (isPlain || isResult(one)) chargeParts(bill, one, depth);
    else chargeValue(bill, one, 'name', 'value');
  }
  const object = nodeAt(callee, 'object');
  if (object !== null) chargeParts(bill, object, depth);
}
