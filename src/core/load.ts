import { isNodeModule } from './builtins.ts';
import type { Check } from './clock.ts';
import { readFile } from './file.ts';
import { type Located, locateEntry, locateInside, splitSpecifier } from './locate.ts';
import { isMinified } from './minified.ts';
import type { ImportMode, PackageFiles } from './model.ts';
import { type FileModel, isUnparsed, type RequireSite } from './program.ts';

export interface LoadedFile {
  /** `name@version/path`. */
  readonly key: string;
  readonly pack: PackageFiles;
  /** Empty when the file could not be parsed. Its `load` unit is marked as unreadable then. */
  readonly model: FileModel;
}

/** What a fixed module name leads to. */
export type Target =
  | { readonly to: 'file'; readonly file: LoadedFile }
  | { readonly to: 'external'; readonly specifier: string }
  | { readonly to: 'nothing' };

/** One set of package versions, read as far as the given entries reach. */
export interface Program {
  readonly packages: readonly PackageFiles[];
  readonly files: ReadonlyMap<string, LoadedFile>;
  readonly targets: ReadonlyMap<RequireSite, Target>;
  readonly unparsed: readonly string[];
  readonly external: ReadonlySet<string>;
}

export interface Entry {
  readonly specifier: string;
  readonly mode: ImportMode;
}

/** Files already read, so that text that is the same in both versions is parsed once. */
export type FileCache = Map<string, FileModel>;

export const packageKey = (pack: PackageFiles): string => `${pack.name}@${pack.version}`;

interface Loading {
  readonly packages: ReadonlyMap<string, PackageFiles>;
  readonly files: Map<string, LoadedFile>;
  readonly unparsed: Set<string>;
  readonly external: Set<string>;
  readonly cache: FileCache;
  readonly check: Check;
}

/** Stands in for a file that exists and cannot be read, so that whoever needs it is told. */
function emptyModel(path: string, text: string): FileModel {
  const outcome = readFile(path.endsWith('.json') ? 'empty.js' : path, '');
  if (outcome.status === 'failed') throw new Error(outcome.why);
  outcome.file.frame.load.unreadable = { cause: 'not_parsed', line: 1 };
  return { ...outcome.file, path, text };
}

function parseOnce(loading: Loading, pack: PackageFiles, path: string): FileModel {
  const text = pack.files.get(path) ?? '';
  const key = `${pack.name}/${path}\n${text}`;
  const known = loading.cache.get(key);
  if (known !== undefined) return known;
  loading.check();
  const outcome = isMinified(text) ? null : readFile(path, text);
  const model = outcome?.status === 'read' ? outcome.file : emptyModel(path, text);
  loading.cache.set(key, model);
  return model;
}

function openFile(loading: Loading, pack: PackageFiles, located: Located): LoadedFile | null {
  if (located.status === 'missing') return null;
  const key = `${packageKey(pack)}/${located.path}`;
  const known = loading.files.get(key);
  if (known !== undefined) return known;
  const isKept = located.status === 'file';
  const model = isKept ? parseOnce(loading, pack, located.path) : emptyModel(located.path, '');
  if (isUnparsed(model.frame.load)) loading.unparsed.add(located.path);
  const file: LoadedFile = { key, pack, model };
  loading.files.set(key, file);
  return file;
}

function resolveSite(loading: Loading, from: LoadedFile, site: RequireSite): Target {
  const { specifier, mode } = site;
  const [name] = splitSpecifier(specifier);
  const isInside = /^[./#]/.test(specifier);
  const other = isInside ? undefined : loading.packages.get(name);
  if (!isInside && other === undefined) {
    if (!isNodeModule(specifier)) loading.external.add(name);
    return { to: 'external', specifier };
  }
  const located =
    other === undefined
      ? locateInside(from.pack, from.model.path, specifier, mode)
      : locateEntry(other, specifier, mode);
  const file = openFile(loading, other ?? from.pack, located);
  return file === null ? { to: 'nothing' } : { to: 'file', file };
}

/**
 * Reads every file that the entries load, directly or not. `hidden` holds paths of the first
 * package that the code only loads by a name which is not known.
 */
export function loadProgram(
  packages: readonly PackageFiles[],
  entries: readonly Entry[],
  cache: FileCache,
  check: Check,
  hidden: readonly string[] = [],
): Program {
  const [main, ...others] = packages;
  const loading: Loading = {
    packages: new Map(
      (main === undefined ? others : [...others, main]).map((pack) => [pack.name, pack]),
    ),
    files: new Map(),
    unparsed: new Set(),
    external: new Set(),
    cache,
    check,
  };
  const targets = new Map<RequireSite, Target>();
  const queue: LoadedFile[] = [];
  if (main !== undefined) {
    for (const { specifier, mode } of entries) {
      openFile(loading, main, locateEntry(main, specifier, mode));
    }
    const known = hidden.filter((path) => main.files.has(path));
    for (const path of known) openFile(loading, main, { status: 'file', path });
  }
  queue.push(...loading.files.values());
  for (let file = queue.shift(); file !== undefined; file = queue.shift()) {
    for (const site of file.model.sites) {
      const count = loading.files.size;
      const target = resolveSite(loading, file, site);
      targets.set(site, target);
      if (target.to === 'file' && loading.files.size > count) queue.push(target.file);
    }
  }
  const { files, unparsed, external } = loading;
  return { packages, files, targets, unparsed: [...unparsed].sort(), external };
}
