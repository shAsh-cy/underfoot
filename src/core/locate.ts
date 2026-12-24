import type { ImportMode, PackageFiles } from './model.ts';

/** Where a specifier leads inside one package, or that it leads nowhere. */
export type Located =
  | { readonly status: 'file'; readonly path: string }
  /** The path exists but its content was not kept: a native addon, or a script over the limit. */
  | { readonly status: 'asset' | 'refused'; readonly path: string }
  | { readonly status: 'missing' };

/** Conditions of an `exports` map that a tool sets. */
type Conditions = Pick<ReadonlySet<string>, 'has'>;

const CONDITIONS: Readonly<Record<ImportMode, Conditions>> = {
  import: new Set(['node', 'import', 'module-sync', 'module', 'default']),
  require: new Set(['node', 'require', 'module-sync', 'default']),
};

/**
 * Every condition that some tool could set. An `import` that a compiler turned into `require` can
 * take both ways, and a `require` that somebody wrote cannot.
 */
const ANY: Readonly<Record<ImportMode, Conditions>> = {
  import: { has: (name) => !name.startsWith('types') },
  require: { has: (name) => !name.startsWith('types') && name !== 'import' },
};

const MISSING: Located = { status: 'missing' };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The longest path that can be installed. A star in a map can stand many times in a target. */
const MOST_PATH = 4096;

/** Conditions inside conditions. Real maps have two or three levels. */
const MOST_LEVELS = 32;

/** Every target that the conditions allow, best first. */
function targetsOf(value: unknown, taken: Conditions, level = 0): readonly string[] {
  if (typeof value === 'string') return value.length > MOST_PATH ? [] : [value];
  if (level > MOST_LEVELS) return [];
  if (Array.isArray(value)) return value.flatMap((one) => targetsOf(one, taken, level + 1));
  if (!isRecord(value)) return [];
  return Object.keys(value).flatMap((name) =>
    taken.has(name) ? targetsOf(value[name], taken, level + 1) : [],
  );
}

/** Looks a subpath up in an `exports` or `imports` map, patterns included. */
function fromMap(
  map: Readonly<Record<string, unknown>>,
  subpath: string,
  taken: Conditions,
): readonly string[] {
  if (subpath.length > MOST_PATH) return [];
  if (Object.hasOwn(map, subpath)) return targetsOf(map[subpath], taken);
  const patterns = Object.keys(map)
    .filter((key) => key.includes('*') || key.endsWith('/'))
    .sort((left, right) => right.length - left.length || (left < right ? -1 : 1));
  for (const pattern of patterns) {
    const [head = '', tail = ''] = pattern.split('*');
    if (!subpath.startsWith(head) || !subpath.endsWith(tail)) continue;
    if (subpath.length < head.length + tail.length) continue;
    const middle = subpath.slice(head.length, subpath.length - tail.length);
    return targetsOf(map[pattern], taken).map((target) =>
      pattern.includes('*') ? target.replaceAll('*', middle) : `${target}${middle}`,
    );
  }
  return [];
}

function normalize(path: string): string | null {
  const parts: string[] = [];
  for (const part of path.split('/')) {
    if (part === '' || part === '.') continue;
    if (part !== '..') parts.push(part);
    else if (parts.pop() === undefined) return null;
  }
  return parts.join('/');
}

function exact(pack: PackageFiles, path: string): Located | null {
  if (pack.files.has(path)) return { status: 'file', path };
  if (pack.refused.includes(path)) return { status: 'refused', path };
  return pack.assets.includes(path) ? { status: 'asset', path } : null;
}

const EXTENSIONS = ['', '.js', '.json', '.node', '.cjs', '.mjs'];

function nestedMain(pack: PackageFiles, folder: string): string | null {
  const text = pack.files.get(folder === '' ? 'package.json' : `${folder}/package.json`);
  if (text === undefined || folder === '') return null;
  try {
    const main: unknown = Reflect.get(Object(JSON.parse(text)), 'main');
    return typeof main === 'string' ? main : null;
  } catch {
    return null;
  }
}

function withExtension(
  pack: PackageFiles,
  path: string,
  extensions: readonly string[],
): Located | null {
  for (const extension of extensions) {
    const found = exact(pack, `${path}${extension}`);
    if (found !== null) return found;
  }
  return null;
}

/** Finds a file the way `require` does: as written, with an extension, then as a folder. */
function locateFile(pack: PackageFiles, written: string, isNested = false): Located {
  const path = normalize(written);
  if (path === null) return MISSING;
  const isFolder = path === '' || written.endsWith('/');
  const direct = isFolder ? null : withExtension(pack, path, EXTENSIONS);
  if (direct !== null) return direct;
  const main = isNested ? null : nestedMain(pack, path);
  const inner = main === null ? MISSING : locateFile(pack, `${path}/${main}`, true);
  if (inner.status !== 'missing') return inner;
  const index = path === '' ? 'index' : `${path}/index`;
  return withExtension(pack, index, EXTENSIONS.slice(1)) ?? MISSING;
}

function firstFound(pack: PackageFiles, targets: readonly string[]): Located {
  for (const target of targets) {
    const path = normalize(target);
    const found = path === null ? null : exact(pack, path);
    if (found !== null) return found;
  }
  return MISSING;
}

/** Splits `@scope/name/sub/path` into the package name and `./sub/path`. */
export function splitSpecifier(specifier: string): readonly [name: string, subpath: string] {
  const parts = specifier.split('/');
  const count = specifier.startsWith('@') ? 2 : 1;
  const rest = parts.slice(count).join('/');
  return [parts.slice(0, count).join('/'), rest === '' ? '.' : `./${rest}`];
}

function exportsMap(value: unknown): Readonly<Record<string, unknown>> | null {
  if (value === null || value === undefined) return null;
  const isMap = isRecord(value) && Object.keys(value).some((key) => key.startsWith('.'));
  return isMap ? value : { '.': value };
}

function locateMain(pack: PackageFiles, mode: ImportMode): Located {
  const { main, module } = pack.manifest;
  // Bundlers read `module`, and Node does not. It only counts when there is nothing else.
  const written = main ?? (mode === 'import' ? module : null);
  const found = written === null ? MISSING : locateFile(pack, written);
  return found.status === 'missing' ? locateFile(pack, '') : found;
}

function locateWith(
  pack: PackageFiles,
  specifier: string,
  mode: ImportMode,
  taken: Conditions,
): Located {
  const [, subpath] = splitSpecifier(specifier);
  const map = exportsMap(pack.manifest.exports);
  if (map !== null) return firstFound(pack, fromMap(map, subpath, taken));
  return subpath === '.' ? locateMain(pack, mode) : locateFile(pack, subpath);
}

/** Resolves `package` or `package/sub/path` the way Node does. */
export const locateEntry = (pack: PackageFiles, specifier: string, mode: ImportMode): Located =>
  locateWith(pack, specifier, mode, CONDITIONS[mode]);

/** Whether no tool can find a file of the package for this import. */
export const isGone = (pack: PackageFiles, specifier: string, mode: ImportMode): boolean =>
  locateWith(pack, specifier, mode, ANY[mode]).status === 'missing';

/** One file of a package with the path that code of others writes for it. */
export interface Loadable {
  readonly subpath: string;
  readonly file: string;
}

function* loadableAt(files: readonly string[], key: string, written: string): Generator<Loadable> {
  const isFolder = !key.includes('*');
  const target = normalize(written) ?? '';
  const [head = '', tail = ''] = isFolder ? [`${target}/`] : target.split('*');
  for (const file of files) {
    if (!file.startsWith(head) || !file.endsWith(tail)) continue;
    const middle = file.slice(head.length, file.length - tail.length);
    yield { subpath: isFolder ? key + middle : key.replace('*', () => middle), file };
  }
}

/** Every file that code of others can load by a path of its own. */
export function loadableIn(pack: PackageFiles, mode: ImportMode): readonly Loadable[] {
  const files = [...pack.files.keys()].filter((path) => /\.[cm]?js$/.test(path));
  const map = exportsMap(pack.manifest.exports);
  if (map === null) return files.map((file) => ({ subpath: `./${file}`, file }));
  return Object.keys(map).flatMap((key) => {
    const targets = targetsOf(map[key], CONDITIONS[mode]);
    if (/\*|\/$/.test(key)) return targets.flatMap((one) => [...loadableAt(files, key, one)]);
    const found = firstFound(pack, targets);
    return found.status === 'file' ? [{ subpath: key, file: found.path }] : [];
  });
}

function importsOf(pack: PackageFiles): Readonly<Record<string, unknown>> {
  try {
    const manifest: unknown = JSON.parse(pack.files.get('package.json') ?? '{}');
    const imports: unknown = Reflect.get(Object(manifest), 'imports');
    return isRecord(imports) ? imports : {};
  } catch {
    return {};
  }
}

/** Resolves a relative path or a `#name` written in one file of the package. */
export function locateInside(
  pack: PackageFiles,
  from: string,
  specifier: string,
  mode: ImportMode,
): Located {
  if (specifier.startsWith('#')) {
    return firstFound(pack, fromMap(importsOf(pack), specifier, CONDITIONS[mode]));
  }
  if (specifier.startsWith('/')) return MISSING;
  const folder = from.slice(0, from.lastIndexOf('/') + 1);
  return locateFile(pack, `${folder}${specifier}`);
}
