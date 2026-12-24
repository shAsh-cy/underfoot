import type { AliasList } from './aliases.ts';
import { type FileIndex, joinInside } from './files.ts';
import { FolderMatcher, PatternLimit } from './glob.ts';
import { parseYaml } from './yaml.ts';
import { YamlRefusal } from './yaml-flow.ts';

type Fields = Readonly<Record<string, unknown>>;

/** One `package.json` of the repository. */
export interface RepositoryManifest {
  readonly folder: string;
  readonly fields: Fields;
}

const DEPENDENCY_FIELDS = [
  'dependencies',
  'devDependencies',
  'optionalDependencies',
  'peerDependencies',
];

const isFields = (value: unknown): value is Fields =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const textsIn = (value: unknown): readonly string[] =>
  Array.isArray(value) ? value.filter((one) => typeof one === 'string') : [];

export function readManifest(folder: string, text: string | null): RepositoryManifest | null {
  try {
    const fields: unknown = JSON.parse((text ?? '').replace(/^\uFEFF/, ''));
    return isFields(fields) ? { folder, fields } : null;
  } catch {
    return null;
  }
}

/** Names of all packages that some manifest asks for, with `@scope` for each scope. */
export function dependencyNames(manifests: readonly RepositoryManifest[]): ReadonlySet<string> {
  const names = manifests.flatMap(({ fields }) =>
    DEPENDENCY_FIELDS.flatMap((field) =>
      isFields(fields[field]) ? Object.keys(fields[field]) : [],
    ),
  );
  return new Set(names.flatMap((name) => [name, name.split('/')[0] ?? name]));
}

/** Patterns from `workspaces` in the root manifest. */
export function npmPatterns(root: RepositoryManifest | undefined): readonly string[] {
  const value = root?.fields.workspaces;
  return textsIn(isFields(value) ? value.packages : value);
}

/** Patterns from `pnpm-workspace.yaml`. Null when the file cannot be read. */
export function pnpmPatterns(text: string): readonly string[] | null {
  try {
    return textsIn(parseYaml(text).get('packages'));
  } catch (error) {
    if (error instanceof YamlRefusal) return null;
    throw error;
  }
}

/** Every file that a value of `exports` can lead to, whatever the condition. */
function targetsIn(value: unknown, depth = 0): readonly string[] {
  if (typeof value === 'string') return [value];
  if (depth > 8 || typeof value !== 'object' || value === null) return [];
  return Object.values(value).flatMap((one) => targetsIn(one, depth + 1));
}

/** Paths that the package offers, for example `.` or `./button`, with their targets. */
function entriesOf(fields: Fields): ReadonlyMap<string, readonly string[]> {
  const main = [fields.source, fields.module, fields.main].filter((one) => typeof one === 'string');
  const { exports } = fields;
  const isMap = isFields(exports) && Object.keys(exports).some((key) => key.startsWith('.'));
  const listed = isMap ? Object.entries(exports) : [['.', exports] as const];
  const entries = new Map(listed.map(([key, value]) => [key, targetsIn(value)]));
  const guesses = ['src/index', 'index', 'src/main', 'lib/index'];
  return entries.set('.', [...main, ...(entries.get('.') ?? []), ...guesses]);
}

/** Build output is not in the repository. Its source mostly has the same name under `src`. */
const withSource = (target: string): readonly string[] => [
  target,
  target.replace(/^(\.\/)?(?:dist|build|out|lib)\/(?:esm\/|cjs\/)?/, 'src/'),
];

function addPackage(
  aliases: AliasList,
  index: FileIndex,
  { folder, fields }: RepositoryManifest,
  name: string,
): void {
  for (const [key, targets] of entriesOf(fields)) {
    const pattern = key === '.' ? name : `${name}/${key.replace(/^\.\//, '')}`;
    for (const target of targets.flatMap(withSource)) {
      const inside = joinInside(folder, target);
      if (inside === null) continue;
      if (pattern.includes('*')) aliases.add(pattern, inside);
      else aliases.add(pattern, index.locate(inside) ?? inside);
    }
  }
  aliases.add(`${name}/*`, folder === '' ? '*' : `${folder}/*`);
}

/**
 * Adds the packages of the repository that others in it import by name. False when the patterns
 * ask for too much work, so that some are missing.
 */
export function addWorkspaces(
  aliases: AliasList,
  index: FileIndex,
  manifests: readonly RepositoryManifest[],
  patterns: readonly string[],
): boolean {
  const matcher = new FolderMatcher(patterns);
  try {
    for (const manifest of manifests) {
      const { name } = manifest.fields;
      if (typeof name !== 'string' || manifest.folder === '') continue;
      if (matcher.selects(manifest.folder)) addPackage(aliases, index, manifest, name);
    }
    return true;
  } catch (error) {
    if (error instanceof PatternLimit) return false;
    throw error;
  }
}
