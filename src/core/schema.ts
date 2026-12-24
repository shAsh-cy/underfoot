import type { ChangeKind, PackageResult } from './result.ts';

/** The part of JSON Schema that the result needs. */
export interface Schema {
  readonly type?: 'object' | 'array' | 'string' | 'integer' | 'boolean';
  readonly nullable?: boolean;
  readonly enum?: readonly (string | number)[];
  readonly properties?: Readonly<Record<string, Schema>>;
  readonly items?: Schema;
  readonly maxItems?: number;
  readonly maxLength?: number;
  readonly minimum?: number;
}

const list = (items: Schema, maxItems: number): Schema => ({ type: 'array', items, maxItems });
const object = (properties: Readonly<Record<string, Schema>>): Schema => ({
  type: 'object',
  properties,
});
const oneOf = (...values: readonly string[]): Schema => ({ type: 'string', enum: values });
const nullable = (schema: Schema): Schema => ({ ...schema, nullable: true });

const text: Schema = { type: 'string', maxLength: 1024 };
const count: Schema = { type: 'integer', minimum: 0 };
const flag: Schema = { type: 'boolean' };
const place = object({ file: text, line: count });
const grade = oneOf('exact', 'name');
const unitKind = oneOf('function', 'binding', 'load');

const CHANGES: readonly ChangeKind[] = [
  'body',
  'now_resolves',
  'no_longer_resolves',
  'resolves_elsewhere',
];

const step = object({
  package: text,
  id: text,
  label: text,
  kind: unitKind,
  file: text,
  line: count,
  grade,
});

const changedUnit = object({
  package: text,
  id: text,
  label: text,
  kind: unitKind,
  changes: list(oneOf(...CHANGES), CHANGES.length),
  names: list(text, 100),
  before: place,
  after: place,
});

const callSite = object({
  file: text,
  line: count,
  column: count,
  name: text,
  use: oneOf('call', 'read', 'element', 'member', 'import'),
  reach: oneOf('exact', 'name', 'none', 'unresolved'),
  changed: nullable(count),
  reached: count,
  path: list(step, 100),
  openEnds: count,
});

const surface = object({
  change: oneOf('removed_export', 'changed_declaration'),
  specifier: text,
  name: text,
  before: nullable({ type: 'string', maxLength: 20_000 }),
  after: nullable({ type: 'string', maxLength: 20_000 }),
  uses: list(place, 10_000),
});

const dependency = object({
  name: text,
  fromRange: nullable(text),
  toRange: nullable(text),
  fromVersion: nullable(text),
  toVersion: nullable(text),
  followed: flag,
  note: nullable(text),
});

const power = object({
  power: oneOf(
    'child_process',
    'network',
    'file_write',
    'eval',
    'environment',
    'native_addon',
    'install_script',
  ),
  package: text,
  file: text,
  line: count,
  detail: text,
});

const unreadable = object({
  package: text,
  id: text,
  label: text,
  cause: oneOf('computed_call', 'eval', 'dynamic_import', 'not_parsed', 'no_caller'),
  line: count,
});

/** Schema of one `PackageResult`. Every property is required and no other is allowed. */
export const RESULT_SCHEMA: Schema & {
  readonly properties: Readonly<Record<keyof PackageResult, Schema>>;
} = {
  type: 'object',
  properties: {
    version: { type: 'integer', enum: [1] },
    package: text,
    from: text,
    to: text,
    kind: oneOf('broken_import', 'reaches', 'may_reach', 'no_path', 'unchanged', 'cannot_read'),
    reason: nullable(
      oneOf(
        'minified',
        'native',
        'wasm',
        'over_limit',
        'out_of_time',
        'no_entry',
        'not_parsed',
        'not_available',
      ),
    ),
    detail: nullable(text),
    changed: list(changedUnit, 50_000),
    callSites: list(callSite, 50_000),
    foundation: list(step, 10),
    surface: list(surface, 10_000),
    dependencies: list(dependency, 10_000),
    powers: list(power, 10_000),
    read: object({
      files: count,
      functions: count,
      unreadable: list(unreadable, 50_000),
      unparsed: list(text, 20_000),
      notFollowed: list(text, 20_000),
    }),
  },
};
