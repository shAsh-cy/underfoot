import type { Manifest, PackageFiles } from '../core/model.ts';

type Fields = Readonly<Record<string, unknown>>;

function isFields(value: unknown): value is Fields {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseFields(text: string): Fields {
  try {
    const value: unknown = JSON.parse(text);
    return isFields(value) ? value : {};
  } catch {
    return {};
  }
}

const textOrNull = (value: unknown): string | null => (typeof value === 'string' ? value : null);

/** Keeps only the string values of a record. The result has no prototype. */
export function stringRecord(value: unknown): Record<string, string> {
  const record: Record<string, string> = Object.create(null);
  if (!isFields(value)) return record;
  for (const [key, inner] of Object.entries(value)) {
    if (typeof inner === 'string') record[key] = inner;
  }
  return record;
}

/** Conditions inside conditions. Real `exports` maps have two or three levels. */
const MOST_LEVELS = 32;

/** The map without what is nested too deep. Everybody who walks it calls itself for each level. */
function shallow(value: unknown, level = 0): unknown {
  if (typeof value !== 'object' || value === null) return value;
  if (level > MOST_LEVELS) return null;
  if (Array.isArray(value)) return value.map((one: unknown) => shallow(one, level + 1));
  const inner = Object.entries(value).map(([key, one]) => [key, shallow(one, level + 1)]);
  return Object.fromEntries(inner);
}

/** Reads `package.json`. Anything malformed becomes the empty value for its field. */
export function readManifest(text: string, name: string, version: string): Manifest {
  const fields = parseFields(text);
  return {
    name,
    version,
    main: textOrNull(fields.main),
    module: textOrNull(fields.module),
    type: fields.type === 'module' ? 'module' : 'commonjs',
    exports: shallow(fields.exports) ?? null,
    types: textOrNull(fields.types) ?? textOrNull(fields.typings),
    dependencies: stringRecord(fields.dependencies),
    scripts: stringRecord(fields.scripts),
  };
}

/**
 * Dependencies that an installation may leave out, with their ranges. npm moves them out of the
 * plain dependencies. They are mostly binaries for one platform.
 */
export function optionalNames({ files }: PackageFiles): ReadonlyMap<string, string> {
  const fields = parseFields(files.get('package.json') ?? '');
  return new Map(Object.entries(stringRecord(fields.optionalDependencies)));
}
