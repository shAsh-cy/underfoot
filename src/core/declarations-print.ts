import { type AstNode, isNode, nameOf } from './ast.ts';
import { nodesIn } from './consumer-pattern.ts';

/** New names for parameters and type parameters, so that renaming one is not a change. */
type Names = ReadonlyMap<string, string>;

/** Fields that say nothing about the type. */
const IGNORED = new Set([
  'type',
  'start',
  'end',
  'loc',
  'range',
  'extra',
  'raw',
  'declare',
  'decorators',
  'label',
]);

/** Names that point to a type parameter or to a parameter. */
const REFERENCES: ReadonlyMap<string, 'type' | 'value'> = new Map([
  ['TSTypeReference.typeName', 'type'],
  ['TSTypeParameter.name', 'type'],
  ['TSMappedType.key', 'type'],
  ['TSTypePredicate.parameterName', 'value'],
  ['TSTypeQuery.exprName', 'value'],
]);

/** A type that is nested deeper than this is compared up to here. */
const MOST_LEVELS = 300;

const isTypeList = (node: AstNode): boolean => /^TSTypeParameter/.test(node.type);

function parametersOf(node: AstNode): readonly (AstNode | null)[] {
  return isTypeList(node) ? [] : nodesIn(node.params ?? node.parameters);
}

/** Type parameters that a node introduces: `<T>`, `infer U` and `[K in keyof T]`. */
function typeParametersOf(node: AstNode): readonly string[] {
  const list = isNode(node.typeParameters) ? nodesIn(node.typeParameters.params) : [];
  const introduced = [
    ...list.map((one) => one?.name),
    isNode(node.typeParameter) ? node.typeParameter.name : null,
    node.type === 'TSMappedType' ? node.key : null,
  ];
  return introduced.map(nameOf).filter((name) => name !== null);
}

/** Values and types keep apart, so that `t` and `T` never mix. */
function withNames(node: AstNode, names: Names): Names {
  const values = parametersOf(node).map((one) =>
    nameOf(one?.type === 'RestElement' ? one.argument : one),
  );
  const types = typeParametersOf(node);
  if (values.length + types.length === 0) return names;
  const all = new Map(names);
  values.forEach((name, index) => {
    if (name !== null) all.set(`value ${name}`, `p${index}`);
  });
  for (const name of types) all.set(`type ${name}`, `T${all.size}`);
  return all;
}

/** A parameter is its position, its type and whether it can be left out. */
function printParameter(node: AstNode, names: Names, depth: number): string {
  const rest = node.type === 'RestElement';
  const inner = rest && isNode(node.argument) ? node.argument : node;
  const type = print(node.typeAnnotation ?? inner.typeAnnotation, names, depth);
  return `${rest ? '...' : ''}${node.optional === true ? '?' : ''}${type}`;
}

/** The name that a type parameter or a parameter has here, or null for any other field. */
function reference(node: AstNode, key: string, names: Names): string | null {
  const space = REFERENCES.get(`${node.type}.${key}`);
  const value = node[key];
  if (space === undefined || !isNode(value) || value.type !== 'Identifier') return null;
  return names.get(`${space} ${String(value.name)}`) ?? String(value.name);
}

type Printer = (node: AstNode, names: Names, depth: number) => string | null;

const printParameters: Printer = (node, names, depth) => {
  const list = parametersOf(node);
  if (list.length === 0) return null;
  return list.map((one) => (one === null ? '' : printParameter(one, names, depth))).join();
};

const FIELDS: ReadonlyMap<string, Printer> = new Map<string, Printer>([
  ['params', printParameters],
  ['parameters', printParameters],
  /** The name is known. A variable keeps its type there. */
  ['id', ({ id }, names, depth) => (isNode(id) ? print(id.typeAnnotation, names, depth) : '')],
  ['key', ({ key, computed }) => (computed === true ? null : nameOf(key))],
]);

function printField(node: AstNode, key: string, names: Names, depth: number): string {
  return (
    reference(node, key, names) ??
    FIELDS.get(key)?.(node, names, depth) ??
    print(node[key], names, depth)
  );
}

/** `import('./a').B` names the same type as `B`. */
function withoutImport(node: AstNode): AstNode {
  if (node.type !== 'TSImportType' || !isNode(node.qualifier)) return node;
  return {
    ...node,
    type: 'TSTypeReference',
    typeName: node.qualifier,
    source: null,
    qualifier: null,
  };
}

function print(value: unknown, names: Names, depth: number): string {
  if (depth > MOST_LEVELS || value === null || value === undefined || value === false) return '';
  if (Array.isArray(value)) {
    return value.map((one: unknown) => print(one, names, depth + 1)).join();
  }
  if (typeof value !== 'object') return JSON.stringify(String(value));
  if (!isNode(value)) return JSON.stringify(value);
  const node = withoutImport(value);
  const inner = withNames(node, names);
  const fields = Object.keys(node)
    .filter((key) => !IGNORED.has(key))
    .sort()
    .map((key) => [key, printField(node, key, inner, depth + 1)] as const)
    .filter(([, text]) => text !== '')
    .map(([key, text]) => `${key}:${text}`);
  return `${node.type}{${fields.join(' ')}}`;
}

/** The meaning of a declaration as text: no comments, positions or parameter names. */
export const normalise = (node: AstNode): string => print(node, new Map(), 0);

/** Every kind also matches without its end, or the search would start again at each quote inside. */
const TOKENS =
  /'(?:\\.|[^'\\\n])*'?|"(?:\\.|[^"\\\n])*"?|`(?:\\[\s\S]|[^`\\])*`?|\/\*[\s\S]*?(?:\*\/|$)|\/\/[^\n]*/g;

/** Source text for people: one line, without comments. */
export function plain(text: string): string {
  return text
    .replace(TOKENS, (token) => (token.startsWith('/') ? ' ' : token))
    .replace(/\s+/g, ' ')
    .replace(/(?<=[([]) | (?=[)\]])/g, '')
    .replace(/^(?:export |default |declare )+/, '')
    .replace(/[;,]? ?$/, '')
    .trim();
}
