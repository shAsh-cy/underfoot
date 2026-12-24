import { type AstNode, nameOf, nodeAt, pushChildren, walkTree } from './ast.ts';
import type { Check } from './clock.ts';
import type { Linked } from './link.ts';
import { type LoadedFile, packageKey } from './load.ts';
import type { AnalyzeInput, PackageFiles } from './model.ts';
import type { FileModel } from './program.ts';
import type { Power, PowerFinding } from './result.ts';
import { runsText } from './shapes.ts';
import { valuesOf } from './values.ts';
import type { World } from './world.ts';

/** What a piece of code can do, with the name that gives it: `fs.writeFile`, `process.env.HOME`. */
interface Ability {
  readonly power: Power;
  readonly detail: string;
  readonly line: number;
}

const MODULES: ReadonlyMap<string, Power> = new Map([
  ['child_process', 'child_process'],
  ...['dgram', 'dns', 'http', 'http2', 'https', 'net', 'tls'].map(
    (name) => [name, 'network'] as const,
  ),
  ...['@mapbox/node-pre-gyp', 'bindings', 'node-gyp-build', 'node-pre-gyp'].map(
    (name) => [name, 'native_addon'] as const,
  ),
]);

/** Global names, and members of modules that have harmless members as well. */
const NAMES: ReadonlyMap<string, Power> = new Map([
  ...['EventSource', 'WebSocket', 'XMLHttpRequest', 'fetch', 'navigator.sendBeacon'].map(
    (name) => [name, 'network'] as const,
  ),
  ...['Script', 'compileFunction', 'runInContext', 'runInNewContext', 'runInThisContext'].map(
    (name) => [`vm.${name}`, 'eval'] as const,
  ),
  ['process.dlopen', 'native_addon'],
]);

const FILE_WRITE =
  /^fs(?:\/promises|\.promises)?\.(?:appendFile|chmod|chown|copyFile|cp|createWriteStream|link|mkdir|mkdtemp|rename|rm|rmdir|symlink|truncate|unlink|write|writeFile)(?:Sync)?$/;

/** Whole `process.env`, or one variable. */
const ENVIRONMENT = /^process\.env(?:\.[^.]+)?/;

/** Files without any of these words are not walked, which is nearly all of them. */
const HINT =
  /child_process|\b(?:dgram|dns|https?2?|net|tls|EventSource|WebSocket|XMLHttpRequest|fetch|sendBeacon|fs|env|eval|Function|vm|dlopen|bindings|node-(?:pre-)?gyp|node-gyp-build)\b|\.node\b/;

function powerOfName(path: string): Omit<Ability, 'line'> | null {
  const [whole] = ENVIRONMENT.exec(path) ?? [];
  if (whole !== undefined) return { power: 'environment', detail: whole };
  if (FILE_WRITE.test(path)) return { power: 'file_write', detail: path };
  for (const name of [path, path.split('.')[0] ?? '']) {
    const power = NAMES.get(name);
    if (power !== undefined) return { power, detail: name };
  }
  return null;
}

const isName = (node: AstNode): boolean =>
  node.type === 'Identifier' || node.type === 'MemberExpression';

function abilityOf(world: World, node: AstNode): Ability | null {
  const { line } = node.loc.start;
  if (!isName(node)) {
    const detail = nameOf(nodeAt(node, 'callee')) ?? '';
    return runsText(node) ? { power: 'eval', detail, line } : null;
  }
  for (const value of valuesOf(world, node)) {
    const found = value.kind === 'builtin' ? powerOfName(value.path) : null;
    if (found !== null) return { ...found, line };
  }
  return null;
}

/** `typeof fetch` only asks for the name, and `NODE_ENV` only chooses between two builds. */
function isHarmless(world: World, node: AstNode): boolean {
  if (node.type === 'UnaryExpression') return node.operator === 'typeof';
  if (node.type !== 'MemberExpression') return false;
  return valuesOf(world, node).some(
    (value) => value.kind === 'builtin' && value.path === 'process.env.NODE_ENV',
  );
}

function loadedPowers({ sites }: FileModel): readonly Ability[] {
  return sites.flatMap(({ specifier, line }) => {
    const name = specifier.replace(/^node:/, '');
    const power = name.endsWith('.node') ? 'native_addon' : MODULES.get(name);
    return power === undefined ? [] : [{ power, detail: specifier, line }];
  });
}

function abilitiesOf(world: World, model: FileModel): readonly Ability[] {
  if (!HINT.test(model.text)) return [];
  const found = [...loadedPowers(model)];
  walkTree(model.program, null, (node, _, push) => {
    if (isHarmless(world, node)) return;
    const ability = abilityOf(world, node);
    if (ability === null) pushChildren(node, null, push);
    else found.push(ability);
  });
  return found;
}

/** One line for each power, and one for each variable of the environment. */
const keyOf = ({ power, detail }: Ability): string => (power === 'environment' ? detail : power);

const WHOLE_ENVIRONMENT = 'process.env';

/** Everything that some code can do, for code that is compared as a whole. */
function allKeys(world: World, files: readonly LoadedFile[], check: Check): ReadonlySet<string> {
  const keys = new Set<string>();
  for (const { model } of files) {
    check();
    for (const one of abilitiesOf(world, model)) keys.add(keyOf(one));
  }
  return keys;
}

/** What the loaded code can do now and could not do before, each at the first place. */
export function newPowers(before: Linked, after: Linked, check: Check): readonly PowerFinding[] {
  const old = [...before.world.program.files.values()];
  const shared = new Set(old.map(({ model }) => model));
  const found = new Map<string, PowerFinding>();
  for (const { model, pack } of after.world.program.files.values()) {
    if (shared.has(model)) continue;
    check();
    for (const one of abilitiesOf(after.world, model)) {
      const { power, detail, line } = one;
      const finding = { power, package: packageKey(pack), file: model.path, line, detail };
      if (!found.has(keyOf(one))) found.set(keyOf(one), finding);
    }
  }
  if (found.size === 0) return [];
  const known = allKeys(before.world, old, check);
  return [...found].flatMap(([key, finding]) => {
    const isKnown = finding.power === 'environment' && known.has(WHOLE_ENVIRONMENT);
    return isKnown || known.has(key) ? [] : [finding];
  });
}

/** Scripts that npm runs when it installs a package from the registry. */
const INSTALL_SCRIPTS = ['preinstall', 'install', 'postinstall'];

const LONGEST_DETAIL = 200;

/** The scripts of a package. With a `binding.gyp` npm compiles it, also when no script says so. */
function installScripts({ manifest, files, assets }: PackageFiles): ReadonlyMap<string, string> {
  const own = INSTALL_SCRIPTS.flatMap((name) => {
    const script = Object.hasOwn(manifest.scripts, name) ? manifest.scripts[name] : undefined;
    return script === undefined ? [] : [[name, script] as const];
  });
  const isBuilt = files.has('binding.gyp') || assets.includes('binding.gyp');
  const isSet = own.some(([name]) => name !== 'postinstall');
  return new Map(isBuilt && !isSet ? [...own, ['install', 'node-gyp rebuild']] : own);
}

function lineOfScript({ files }: PackageFiles, name: string): number {
  const lines = files.get('package.json')?.split('\n') ?? [];
  return lines.findIndex((line) => line.includes(`"${name}"`)) + 1;
}

/** Install scripts that are new or that run something else now. */
export function newScripts(input: AnalyzeInput): readonly PowerFinding[] {
  return [input, ...input.dependencies].flatMap(({ before, after }) => {
    const old = installScripts(before);
    return [...installScripts(after)].flatMap(([name, script]): PowerFinding[] => {
      if (old.get(name) === script) return [];
      const detail = `${name}: ${script}`.slice(0, LONGEST_DETAIL);
      const line = Math.max(1, lineOfScript(after, name));
      const place = { package: packageKey(after), file: 'package.json', line };
      return [{ power: 'install_script', ...place, detail }];
    });
  });
}
