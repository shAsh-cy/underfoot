import type { Manifest } from '../core/model.ts';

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

/** Reads `package.json`. Anything malformed becomes the empty value for its field. */
export function readManifest(text: string, name: string, version: string): Manifest {
  const fields = parseFields(text);
  return {
    name,
    version,
    main: textOrNull(fields.main),
    module: textOrNull(fields.module),
    type: fields.type === 'module' ? 'module' : 'commonjs',
    exports: fields.exports ?? null,
    types: textOrNull(fields.types) ?? textOrNull(fields.typings),
    dependencies: stringRecord(fields.dependencies),
    scripts: stringRecord(fields.scripts),
  };
}
