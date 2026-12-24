import type { Holder, Value } from './holders.ts';
import { unitOfCode } from './marks.ts';
import type { FileUnit, Variable } from './program.ts';

/**
 * What a name leads to: a unit, a variable that holds data, or a text for anything outside of
 * the packages. Unlike the text of a name, this can be compared between two versions.
 */
export type Target = FileUnit | Variable | string;

/** Stands for a module or export that does not exist. The same text as the kind of the value. */
export const MISSING = 'missing';
export const NONE = 'none';

export const isUnit = (target: Target): target is FileUnit =>
  typeof target !== 'string' && 'facts' in target;

/** True when no name in the version leads anywhere. */
export const isUnresolved = (targets: readonly Target[]): boolean =>
  targets.every((one) => one === MISSING || one === NONE || String(one).startsWith('free:'));

/** True when code of the packages was behind a name before, and the name does not exist now. */
export const isGone = (before: readonly Target[], after: readonly Target[]): boolean =>
  isUnresolved(after) ||
  (before.some(isUnit) && !after.some(isUnit) && after.some((one) => isUnresolved([one])));

/** `.b.c` stands for a place in a value that is not known. */
export const isPlace = (target: Target): target is string =>
  typeof target === 'string' && target.startsWith('.');

/** Data without a unit is compared where it is written. */
export const isCompared = (target: Target): boolean =>
  isUnit(target) || isPlace(target) || String(target).startsWith('outside:');

export function heldTarget(value: Value): Target {
  switch (value.kind) {
    case 'builtin':
    case 'external':
      return value.path === '' ? 'data' : `outside:${value.path}`;
    case 'heirs':
      return holderTarget(value.of);
    case 'wrapped':
    case 'host':
      return value.module.load;
    case 'missing':
    case 'unknown':
      return value.kind;
    default:
      return holderTarget(value);
  }
}

export function holderTarget(holder: Holder): Target {
  const { kind, node, unit, module, classInfo } = holder;
  if (kind === 'class') return classInfo?.unit ?? NONE;
  if (kind === 'function') return unitOfCode(node) ?? NONE;
  if (kind === 'module') return module?.load ?? NONE;
  return kind === 'object' ? (unit ?? 'object') : kind;
}
