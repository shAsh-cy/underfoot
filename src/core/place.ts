import type { AstNode, Push } from './ast.ts';
import type { FactKind, FileUnit, Handed } from './program.ts';
import type { UnreadableCause } from './result.ts';
import { type Builder, type Naming, nameInside } from './units.ts';

/**
 * How the code around an expression uses its value. `value`: it can be called later. `callee`: it
 * is called here. `test`: only looked at. `chain`: a member of it is used, which is noted already.
 * `held`: it is stored under a name, and whoever reads that name is charged.
 */
export type Role = 'value' | 'callee' | 'test' | 'chain' | 'held';

export interface At extends Naming {
  readonly unit: FileUnit;
  readonly role: Role;
  /** Set when the value itself goes to other code and nothing here calls it. */
  readonly handed: Handed | null;
  /** The same place in every other role. */
  readonly as: Readonly<Record<Role, At>>;
}

export type Scan = (builder: Builder, node: AstNode, at: At, push: Push<At>) => void;

/** Makes the other roles of a place when they are asked for, because most never are. */
class Roles implements Record<Role, At> {
  readonly #unit: FileUnit;
  readonly #naming: Naming;
  readonly #made: Partial<Record<Role, At>> = {};

  constructor(unit: FileUnit, naming: Naming) {
    this.#unit = unit;
    this.#naming = naming;
  }

  make(role: Role, handed: Handed | null): At {
    const { name, anonymous } = this.#naming;
    return { unit: this.#unit, name, anonymous, role, handed, as: this };
  }

  #plain(role: Role): At {
    const known = this.#made[role] ?? this.make(role, null);
    this.#made[role] = known;
    return known;
  }

  get value(): At {
    return this.#plain('value');
  }
  get callee(): At {
    return this.#plain('callee');
  }
  get test(): At {
    return this.#plain('test');
  }
  get chain(): At {
    return this.#plain('chain');
  }
  get held(): At {
    return this.#plain('held');
  }
}

export const placeIn = (
  unit: FileUnit,
  naming: Naming,
  role: Role,
  handed: Handed | null = null,
): At => new Roles(unit, { name: naming.name, anonymous: naming.anonymous }).make(role, handed);

/** A place for a value with a name of its own inside the unit. */
export const inside = (
  at: At,
  name: string,
  anonymous: boolean,
  role: Role = at.role,
  handed: Handed | null = null,
): At => placeIn(at.unit, { name: nameInside(at.unit.name, name), anonymous }, role, handed);

export function note(
  unit: FileUnit,
  kind: FactKind,
  node: AstNode,
  handed: Handed | null = null,
): void {
  unit.facts.push({ kind, node, handed });
}

export function markUnreadable(unit: FileUnit, cause: UnreadableCause, node: AstNode): void {
  unit.unreadable ??= { cause, line: node.loc.start.line };
}
