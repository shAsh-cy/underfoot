import { type AstNode, isClass, isFunction, nameOf, nodeAt } from './ast.ts';
import { constantOf } from './constants.ts';
import { exportedBy, isOwnValue, ownerOf } from './owned.ts';
import type { FileUnit } from './program.ts';
import { isAlias, unwrap } from './shapes.ts';
import { targetName } from './writes.ts';

export interface Chain {
  readonly targets: readonly AstNode[];
  readonly value: AstNode;
}

/** `a = b.c = value` as its targets and the one value they all get. */
export function chainOf(node: AstNode): Chain {
  const targets: AstNode[] = [];
  let value = node;
  while (value.type === 'AssignmentExpression' && value.operator === '=') {
    const left = nodeAt(value, 'left');
    const right = nodeAt(value, 'right');
    if (left === null || right === null) break;
    targets.push(left);
    value = unwrap(right);
  }
  return { targets, value };
}

export function chainName(chain: Chain, isExport: boolean): string {
  const { targets, value } = chain;
  const own = isExport && isFunction(value) ? nameOf(value.id) : null;
  if (own !== null) return own;
  if (isExport && value.type === 'ObjectExpression') return 'exports';
  const plain = targets.find((one) => one.type === 'Identifier' && exportedBy(one) === null);
  return targetName(plain ?? targets[0] ?? value) ?? '[value]';
}

export const isData = (value: AstNode): boolean =>
  !isFunction(value) && !isClass(value) && !isAlias(value);

/** The unit of a name that has data already and gets more of it. */
export function filledUnit({ targets, value }: Chain): FileUnit | null {
  if (!isData(value)) return null;
  for (const target of targets) {
    const unit = target.type === 'Identifier' ? ownerOf(target)?.unit : null;
    if (unit !== null && unit !== undefined) return unit;
  }
  return null;
}

/** True when readers inside the package find at least one of the targets again. */
export const isDefinition = ({ targets }: Chain): boolean =>
  targets.some((one) => /^(?:Identifier|MemberExpression)$/.test(one.type) && isOwnValue(one));

/** `exports.a = void 0` only announces a name that gets its value further down. */
export function isAnnouncement({ targets, value }: Chain): boolean {
  const known = constantOf(value);
  if (known === null || known.value !== undefined) return false;
  return targets.every((one) => exportedBy(nodeAt(one, 'object') ?? one) !== null);
}
