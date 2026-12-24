import { type AstNode, isNode, nameOf } from './ast.ts';
import { nodesIn } from './consumer-pattern.ts';
import { NAMESPACES, type Part } from './declarations.ts';
import { normalise, plain } from './declarations-print.ts';

export interface Difference {
  readonly before: string;
  readonly after: string;
}

type Parts = readonly Part[];

/** Longest text of a declaration in a result. */
const MOST_TEXT = 2_000;

const shorten = (text: string): string =>
  text.length <= MOST_TEXT ? text : `${text.slice(0, MOST_TEXT - 3)}...`;

const isNamespace = ({ node }: Part): boolean =>
  node.type === 'TSModuleDeclaration' || NAMESPACES.has(node.type);

const slice = ({ text }: Part, start: number, end: number): string => plain(text.slice(start, end));

/** Node that holds the members: a body, or the braces of `type A = { ... }`. */
function holderOf({ node }: Part): AstNode | null {
  if (isNode(node.body)) return node.body;
  const type = node.type === 'TSTypeAliasDeclaration' ? node.typeAnnotation : null;
  return isNode(type) && type.type === 'TSTypeLiteral' ? type : null;
}

/** An interface, an enum or an object type: a set of members. */
const isBag = (part: Part): boolean =>
  /^TS(?:Interface|Enum|TypeAlias)Declaration$/.test(part.node.type) && holderOf(part) !== null;

function membersOf(part: Part): readonly AstNode[] {
  const holder = holderOf(part);
  return nodesIn(
    holder?.type === 'TSInterfaceBody' ? holder.body : (holder?.members ?? holder?.body),
  ).filter((one) => one !== null);
}

/** Everything before the members: `class A<T> extends B`. */
function header(part: Part): string {
  const { node } = part;
  return slice(part, node.start, holderOf(part)?.start ?? node.end);
}

/** The type behind `const f: (a: A) => B`. */
function functionType({ node }: Part): AstNode | null {
  if (node.type === 'TSDeclareFunction') return node;
  const outer =
    node.type === 'VariableDeclarator' && isNode(node.id) ? node.id.typeAnnotation : null;
  const type = isNode(outer) ? outer.typeAnnotation : null;
  return isNode(type) && type.type === 'TSFunctionType' ? type : null;
}

/** A class stands for its constructor here. Its methods are compared where they are used. */
const constructors = (part: Part): readonly AstNode[] =>
  membersOf(part).filter((one) => one.kind === 'constructor');

/** `function f(a: A): B` and `const f: (a: A) => B` mean the same to a caller. */
function meaning(part: Part): string {
  const { node } = part;
  const type = functionType(part);
  if (type !== null)
    return normalise({ ...type, type: 'TSFunctionType', id: null, async: null, generator: null });
  if (node.type !== 'ClassDeclaration') return normalise(node);
  return [{ ...node, body: null }, ...constructors(part)].map(normalise).join('\n');
}

function show(part: Part): string {
  const { node } = part;
  if (node.type === 'VariableDeclarator') return `const ${slice(part, node.start, node.end)}`;
  if (node.type !== 'ClassDeclaration') return slice(part, node.start, node.end);
  const inner = constructors(part).map((one) => slice(part, one.start, one.end));
  return inner.length === 0 ? header(part) : `${header(part)} { ${inner.join('; ')} }`;
}

interface Member {
  readonly part: Part;
  readonly node: AstNode;
  readonly name: string;
  readonly meaning: string;
}

const allMembers = (parts: Parts): readonly Member[] =>
  parts.flatMap((part) =>
    membersOf(part).map((node) => ({
      part,
      node,
      name: nameOf(node.key ?? node.id) ?? node.type,
      meaning: normalise(node),
    })),
  );

function without(members: readonly Member[], others: readonly Member[]): readonly Member[] {
  const known = new Set(others.map((one) => `${one.name} ${one.meaning}`));
  return members.filter((one) => !known.has(`${one.name} ${one.meaning}`));
}

function showBag(parts: Parts, members: readonly Member[]): string {
  const [first] = parts;
  const inner = members.map(({ part, node }) => slice(part, node.start, node.end));
  const title = first === undefined ? '' : header(first).replace(/ ?=$/, '');
  return shorten(`${title} { ${inner.length === 0 ? '...' : inner.join('; ')} }`);
}

/** Members that differ. A new member counts only when it is required. */
function compareBags(before: Parts, after: Parts): Difference | null {
  const [old, now] = [allMembers(before), allMembers(after)];
  const names = new Set(old.map((one) => one.name));
  const isRequired = ({ type, optional }: AstNode): boolean =>
    type.endsWith('Signature') && optional !== true;
  const gone = without(old, now);
  const added = without(now, old).filter((one) => names.has(one.name) || isRequired(one.node));
  if (gone.length + added.length === 0) return null;
  return { before: showBag(before, gone), after: showBag(after, added) };
}

/** Overloads that are the same in both versions are left out. */
function compareWhole(before: Parts, after: Parts): Difference | null {
  if (before.length === 0 || after.length === 0) return null;
  const only = (parts: Parts, others: Parts): Parts => {
    const known = new Set(others.map(meaning));
    return parts.filter((part) => !known.has(meaning(part)));
  };
  const [gone, added] = [only(before, after), only(after, before)];
  if (gone.length + added.length === 0) return null;
  const text = (parts: Parts, all: Parts): string =>
    shorten((parts.length === 0 ? all : parts).map(show).join('; '));
  return { before: text(gone, before), after: text(added, after) };
}

/**
 * Compares what two versions declare under one name. Null when it means the same. An interface
 * matters only to code that names it as a type. A namespace only holds other names, which are
 * compared where they are used.
 */
export function compareParts(before: Parts, after: Parts, asType: boolean): Difference | null {
  const pick = (parts: Parts, bags: boolean): Parts =>
    parts.filter((one) => !isNamespace(one) && isBag(one) === bags);
  const whole = compareWhole(pick(before, false), pick(after, false));
  if (whole !== null || !asType) return whole;
  const [old, now] = [pick(before, true), pick(after, true)];
  return old.length === 0 || now.length === 0 ? null : compareBags(old, now);
}
