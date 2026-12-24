import type { AliasList } from './aliases.ts';
import { joinInside } from './files.ts';
import { parseJsonc } from './jsonc.ts';

export type ReadInside = (path: string) => Promise<string | null>;

type Fields = Readonly<Record<string, unknown>>;

interface Settings {
  /** Folder of `baseUrl` with the folder of the file that sets it. */
  readonly base: Origin<string> | null;
  readonly paths: Origin<ReadonlyMap<string, readonly string[]>> | null;
}

interface Origin<Value> {
  readonly folder: string;
  readonly value: Value;
}

const NOTHING: Settings = { base: null, paths: null };
/** `${configDir}` stands for the folder of the file that an editor opens, not of a parent. */
const CONFIG_FOLDER = /^\$\{configDir\}\/?/;

const isFields = (value: unknown): value is Fields =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const textsIn = (value: unknown): readonly string[] =>
  (Array.isArray(value) ? value : [value]).filter((one) => typeof one === 'string');

const folderOf = (file: string): string => file.slice(0, Math.max(0, file.lastIndexOf('/')));

function readPaths(value: unknown): ReadonlyMap<string, readonly string[]> | null {
  if (!isFields(value)) return null;
  return new Map(Object.entries(value).map(([pattern, targets]) => [pattern, textsIn(targets)]));
}

/** Reads TypeScript settings with everything they extend, as long as it is in the repository. */
export class ConfigReader {
  readonly #read: ReadInside;
  readonly #files = new Map<string, Promise<Fields | null>>();
  readonly #settings = new Map<string, Settings>();

  constructor(read: ReadInside) {
    this.#read = read;
  }

  #fields(file: string): Promise<Fields | null> {
    const known = this.#files.get(file);
    if (known !== undefined) return known;
    const pending = this.#read(file).then((text) => {
      const value = text === null ? null : parseJsonc(text);
      return isFields(value) ? value : null;
    });
    this.#files.set(file, pending);
    return pending;
  }

  /** The file that `extends` or `references` names. Packages and absolute paths are not read. */
  async #resolve(folder: string, name: string): Promise<string | null> {
    if (!/^\.{1,2}\//.test(name)) return null;
    const file = joinInside(folder, name);
    if (file === null) return null;
    if ((await this.#fields(file)) !== null) return file;
    return (await this.#fields(`${file}.json`)) === null ? null : `${file}.json`;
  }

  /** Settings of one file. A file that extends itself in a circle adds nothing. */
  async settings(file: string): Promise<Settings> {
    const known = this.#settings.get(file);
    if (known !== undefined) return known;
    this.#settings.set(file, NOTHING);
    const fields = await this.#fields(file);
    const folder = folderOf(file);
    let result = NOTHING;
    for (const name of textsIn(fields?.extends)) {
      const parent = await this.#resolve(folder, name);
      const inherited = parent === null ? NOTHING : await this.settings(parent);
      result = { base: inherited.base ?? result.base, paths: inherited.paths ?? result.paths };
    }
    const options = isFields(fields?.compilerOptions) ? fields.compilerOptions : {};
    const paths = readPaths(options.paths);
    if (typeof options.baseUrl === 'string') {
      result = { ...result, base: { folder, value: options.baseUrl } };
    }
    if (paths !== null) result = { ...result, paths: { folder, value: paths } };
    this.#settings.set(file, result);
    return result;
  }

  /** Files that a file with `references` splits its settings into. */
  async references(file: string): Promise<readonly string[]> {
    const references = (await this.#fields(file))?.references;
    if (!Array.isArray(references)) return [];
    const names = references.flatMap((one) => (isFields(one) ? textsIn(one.path) : []));
    const files = names
      .filter((name) => name.endsWith('.json'))
      .map((name) => this.#resolve(folderOf(file), name));
    return (await Promise.all(files)).filter((one) => one !== null);
  }
}

/** Resolves a path of the settings to a path in the repository. */
function place(leaf: string, folder: string, value: string): string | null {
  return CONFIG_FOLDER.test(value)
    ? joinInside(leaf, value.replace(CONFIG_FOLDER, './'))
    : joinInside(folder, value);
}

/** Adds the aliases of one settings file. */
export function addAliases(aliases: AliasList, file: string, { base, paths }: Settings): void {
  const leaf = folderOf(file);
  const baseFolder = base === null ? null : place(leaf, base.folder, base.value);
  const from = baseFolder ?? paths?.folder ?? leaf;
  const addTarget = (pattern: string, target: string): void => {
    const inside = place(leaf, from, target);
    if (inside === null) return;
    if (pattern !== '*') aliases.add(pattern, inside);
    else if (/(?:^|\/)\*$/.test(inside)) aliases.addFolder(inside.replace(/\/?\*$/, ''));
  };
  for (const [pattern, targets] of paths?.value ?? []) {
    for (const target of targets) addTarget(pattern, target);
  }
  if (baseFolder !== null) aliases.addFolder(baseFolder);
}
