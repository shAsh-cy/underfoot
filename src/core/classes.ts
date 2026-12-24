import { type AstNode, isFunction, nodeAt, nodesAt, staticKey, textOf } from './ast.ts';
import { orderOf, placeOf } from './fields.ts';
import { infoOf } from './marks.ts';
import type { ClassMember, FileUnit } from './program.ts';
import { unwrap } from './shapes.ts';
import { addFunction, addUnit, type Builder } from './units.ts';
import { accessorOf, keyName } from './writes.ts';

interface Place {
  readonly node: AstNode;
  readonly name: string;
  readonly parent: FileUnit;
  /** Members with a getter and a setter. Adding one of the two changes the other. */
  readonly pairs: ReadonlySet<string>;
  /** Fields without a value that change what an instance has, with the value they stand for. */
  readonly bare: ReadonlyMap<AstNode, AstNode>;
}

const pairsIn = (members: readonly AstNode[]): ReadonlySet<string> => {
  const setters = new Set(members.filter(({ kind }) => kind === 'set').map(placeOf));
  const getters = members.filter(({ kind }) => kind === 'get').map(placeOf);
  return new Set(getters.filter((one) => setters.has(one)));
};

/** `name;` stands for `name = undefined`. */
const nothingAt = ({ start, end, loc }: AstNode): AstNode => {
  const zero = { type: 'Literal', start, end, loc, value: 0, raw: '0' };
  return {
    type: 'UnaryExpression',
    start,
    end,
    loc,
    operator: 'void',
    prefix: true,
    argument: zero,
  };
};

/** The fields that the constructor fills in any case, in statements of its own. */
function filledFields(members: readonly AstNode[]): ReadonlySet<string> {
  const construct = members.find((one) => one.kind === 'constructor');
  const code = construct === undefined ? null : nodeAt(construct, 'value');
  const body = code === null ? null : nodeAt(code, 'body');
  const names = (body === null ? [] : nodesAt(body, 'body')).flatMap((statement) => {
    const assigned = nodeAt(statement, 'expression');
    const target = assigned?.type === 'AssignmentExpression' ? nodeAt(assigned, 'left') : null;
    if (target === null || nodeAt(target, 'object')?.type !== 'ThisExpression') return [];
    return staticKey(target, 'property') ?? [];
  });
  return new Set(names);
}

/**
 * A field without a value hides what the base class set or inherits. Compilers add and drop such
 * fields for members that the constructor fills, and there they do nothing.
 */
function bareFields(members: readonly AstNode[]): ReadonlyMap<AstNode, AstNode> {
  const filled = filledFields(members);
  const fields = members.filter((one) => {
    if (one.type !== 'PropertyDefinition' || nodeAt(one, 'value') !== null) return false;
    if (one.declare === true || nodeAt(one, 'key')?.type === 'PrivateIdentifier') return false;
    return one.static === true || !filled.has(staticKey(one, 'key') ?? '');
  });
  return new Map(fields.map((one) => [one, nothingAt(one)]));
}

const memberKind = (member: AstNode, { node, pairs }: Place): string => {
  const isPair = accessorOf(member) !== null && pairs.has(placeOf(member));
  return `${member.static === true ? 'static' : ''}${isPair ? ' pair' : ''}${orderOf(node, member)}`;
};

function addMember(builder: Builder, member: AstNode, place: Place): ClassMember | null {
  const value = nodeAt(member, 'value') ?? place.bare.get(member) ?? null;
  if (value === null) return null;
  const written = nodeAt(member, 'key');
  const key = staticKey(member, 'key') ?? textOf(written) ?? written;
  const isStatic = member.static === true;
  const accessor = accessorOf(member);
  const name = `${place.name}.${keyName(key)}${accessor === 'set' ? '=' : ''}`;
  const naming = { name, anonymous: false, member: memberKind(member, place) };
  const receiver = { on: 'class', node: place.node, isStatic } as const;
  const inner = unwrap(value);
  if (isFunction(inner)) {
    const info = infoOf(inner);
    if (info !== null) info.accessor ??= accessor;
    const unit = addFunction(builder, inner, naming, place.parent, receiver);
    return { key, value: inner, accessor, isStatic, unit };
  }
  const unit = addUnit(builder, {
    ...naming,
    kind: 'binding',
    parts: [value],
    info: null,
    parent: place.parent,
  });
  builder.holders.set(value, unit);
  return { key, value, accessor, isStatic, unit };
}

/** Makes one unit for the class itself and one for each member. */
export function addClass(
  builder: Builder,
  node: AstNode,
  name: string,
  parent: FileUnit | null,
): void {
  if (builder.classes.has(node)) return;
  const input = { name, anonymous: false, kind: 'binding', parts: [node], info: null } as const;
  const unit = addUnit(builder, { ...input, parts: [node], parent });
  const body = nodeAt(node, 'body');
  const written = body === null ? [] : nodesAt(body, 'body');
  const [pairs, bare] = [pairsIn(written), bareFields(written)];
  const place: Place = { node, name: unit.name, parent: unit, pairs, bare };
  const members = written.flatMap((member) => {
    if (member.type === 'StaticBlock') return [];
    const added = addMember(builder, member, place);
    return added === null ? [] : [added];
  });
  builder.classes.set(node, {
    node,
    unit,
    members,
    construct: members.find((one) => one.key === 'constructor' && !one.isStatic)?.unit ?? null,
    fields: members.flatMap(({ isStatic, unit: field }) =>
      !isStatic && field?.kind === 'binding' ? [field] : [],
    ),
    hasStaticBlock: written.some((member) => member.type === 'StaticBlock'),
  });
}

/** The code that runs when the class is defined, apart from its fields. */
export function classParts(node: AstNode): readonly AstNode[] {
  const base = nodeAt(node, 'superClass');
  const body = nodeAt(node, 'body');
  const members = body === null ? [] : nodesAt(body, 'body');
  const keys = members.flatMap((member) => {
    const key = nodeAt(member, 'key');
    return member.computed === true && key !== null ? [key] : [];
  });
  const blocks = members.filter((member) => member.type === 'StaticBlock');
  return [...(base === null ? [] : [base]), ...keys, ...blocks];
}
