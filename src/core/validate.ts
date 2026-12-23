import type { PackageResult } from './result.ts';
import { RESULT_SCHEMA, type Schema } from './schema.ts';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function matchesText(schema: Schema, value: string): boolean {
  return value.length <= (schema.maxLength ?? Number.POSITIVE_INFINITY);
}

function matchesObject(schema: Schema, value: unknown): boolean {
  if (!isRecord(value)) return false;
  const properties = schema.properties ?? {};
  const names = Object.keys(properties);
  if (Object.keys(value).length !== names.length) return false;
  return names.every((name) => {
    const inner = properties[name];
    return inner !== undefined && Object.hasOwn(value, name) && matches(inner, value[name]);
  });
}

function matchesArray(schema: Schema, value: unknown): boolean {
  if (!Array.isArray(value)) return false;
  if (value.length > (schema.maxItems ?? Number.POSITIVE_INFINITY)) return false;
  const { items } = schema;
  return items === undefined || value.every((item) => matches(items, item));
}

function matchesType(schema: Schema, value: unknown): boolean {
  switch (schema.type) {
    case 'string':
      return typeof value === 'string' && matchesText(schema, value);
    case 'integer':
      return Number.isSafeInteger(value) && Number(value) >= (schema.minimum ?? -Infinity);
    case 'boolean':
      return typeof value === 'boolean';
    case 'array':
      return matchesArray(schema, value);
    default:
      return matchesObject(schema, value);
  }
}

/** Checks a value against a schema. Unknown properties and missing properties both fail. */
export function matches(schema: Schema, value: unknown): boolean {
  if (value === null) return schema.nullable === true;
  if (!matchesType(schema, value)) return false;
  return schema.enum === undefined || schema.enum.some((allowed) => allowed === value);
}

/** Checks that indexes inside the result point at something. */
function isCoherent(result: PackageResult): boolean {
  return result.callSites.every(
    (site) => site.changed === null || site.changed < result.changed.length,
  );
}

export function isPackageResult(value: unknown): value is PackageResult {
  return matches(RESULT_SCHEMA, value) && isCoherent(value as PackageResult);
}
