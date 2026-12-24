import { type AstNode, isNode, nameOf } from './ast.ts';
import type { FileFacts } from './consumer-facts.ts';
import { nodesIn, staticKey } from './consumer-pattern.ts';
import { isOwnRequire } from './consumer-requires.ts';
import { lookup } from './consumer-scope.ts';
import type { Visit } from './consumer-walk.ts';

/**
 * Some code loads a package under a name that no reader of the file can know. When such a file
 * also writes the name of the package as a text, the text can be that name.
 */

/** Methods that load a module, or give the place of one: `module.require`, `jest.requireActual`. */
const LOADING = /^(?:require|requireActual|requireMock|importActual|importMock|runMain|resolve)$/;
/** Methods with a common name only count on something that is known to load modules. */
const OF_LOADERS = /^(?:resolve)$/;
/** Functions and classes that run a file or a text. */
const RUNNING =
  /^(?:Worker|SharedWorker|fork|register|importScripts|eval|Function|runInThisContext|runInNewContext|runInContext|Script|createRequire)$/;

const isLoaderItself = (node: unknown): boolean =>
  isNode(node) && (nameOf(node) === 'require' || node.type === 'MetaProperty');

function isLoadingMember(member: AstNode): boolean {
  const name = staticKey(member, 'property') ?? '';
  if (!LOADING.test(name)) return false;
  return !OF_LOADERS.test(name) || isLoaderItself(member.object);
}

const isRunning = ({ callee }: AstNode): boolean =>
  isNode(callee) && RUNNING.test(staticKey(callee, 'property') ?? nameOf(callee) ?? '');

/** `require` as a value: `const load = require`, or an argument for a wrapper. */
const isLoaderHandedOn = ({ node, parent, key, scope }: Visit): boolean =>
  node.type === 'Identifier' &&
  node.name === 'require' &&
  !isOwnRequire(scope) &&
  !(key === 'object' && parent?.node.type === 'MemberExpression') &&
  !(key === 'callee' && parent?.node.type === 'CallExpression') &&
  !(key === 'argument' && parent?.node.operator === 'typeof');

const isRequireCall = ({ node, scope }: Visit): boolean =>
  nameOf(node.callee) === 'require' && !isOwnRequire(scope);

/** Whether one place loads something whose name is not known. */
function isUnknownLoad(visit: Visit, { requires }: FileFacts): boolean {
  const { node } = visit;
  switch (node.type) {
    case 'ImportExpression':
      return !requires.has(node);
    case 'CallExpression':
    case 'NewExpression':
      return !requires.has(node) && (isRunning(node) || isRequireCall(visit));
    case 'MemberExpression':
      return (
        isLoadingMember(node) && !(isNode(visit.parent?.node) && requires.has(visit.parent.node))
      );
    default:
      return isLoaderHandedOn(visit);
  }
}

function cookedTexts(node: AstNode): string {
  return nodesIn(node.quasis)
    .map((one) => String(Reflect.get(Object(one?.value), 'cooked') ?? ''))
    .join('*');
}

/** `'p/locale/' + name` is written like a template with a hole at the end. */
const isStart = ({ parent, key }: Visit): boolean =>
  key === 'left' && parent?.node.type === 'BinaryExpression' && parent.node.operator === '+';

/** `['p', 'locale', name].join('/')` and `path.join('p', name)`. */
function isJoined({ parent, key }: Visit): boolean {
  const around = parent?.parent?.node;
  const method = parent?.node.type === 'ArrayExpression' ? around : parent?.node.callee;
  const isPart = key === 'elements' || key === 'arguments';
  return isPart && isNode(method) && staticKey(method, 'property') === 'join';
}

/** The text that a node writes, or null when it is none, or the name in a known import. */
export function nameTextOf(visit: Visit, { requires }: FileFacts): string | null {
  const { node, parent, mode } = visit;
  if (mode === 'type' || (parent !== null && requires.has(parent.node))) return null;
  if (node.type === 'TemplateLiteral') return cookedTexts(node);
  if (node.type !== 'Literal' || typeof node.value !== 'string') return null;
  if (isJoined(visit)) return `${node.value}/*`;
  return isStart(visit) || node.value.endsWith('/') ? `${node.value}*` : node.value;
}

export const loadsUnknown = (facts: FileFacts): boolean =>
  [...facts.visits, ...facts.calls].some((visit) => isUnknownLoad(visit, facts));

/** The first call of `eval` in a file, or null. */
export const evalIn = ({ calls }: FileFacts): Visit | null =>
  calls.find(
    ({ node, scope }) => nameOf(node.callee) === 'eval' && lookup(scope, 'eval') === null,
  ) ?? null;

/**
 * What a text means for a package: the text itself when it names the package or a file of it, the
 * package when it is code that names it, and null for every other text.
 */
export function namedBy(text: string, name: string): string | null {
  if (text === name || text.startsWith(`${name}/`)) return text;
  if (text === `${name}*`) return name;
  const isCode = ['"', "'", '`'].some((quote) => text.includes(`${quote}${name}${quote}`));
  return isCode ? name : null;
}
