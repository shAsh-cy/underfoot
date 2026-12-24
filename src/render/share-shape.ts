import type { PackageResult } from '../core/result.ts';

/**
 * How a result is written in a link: lists without names of fields, every text once in a table,
 * and every fixed word as a number. The order of fields is the order in the JSON of a result.
 */
export type Shape =
  | { readonly of: 'text' | 'count' | 'flag' }
  | { readonly of: 'word'; readonly words: readonly string[] }
  | { readonly of: 'maybe'; readonly inner: Shape }
  | { readonly of: 'list'; readonly inner: Shape }
  | { readonly of: 'record'; readonly fields: Readonly<Record<string, Shape>> };

const text: Shape = { of: 'text' };
const count: Shape = { of: 'count' };
const flag: Shape = { of: 'flag' };
const word = (...words: readonly string[]): Shape => ({ of: 'word', words });
const maybe = (inner: Shape): Shape => ({ of: 'maybe', inner });
const list = (inner: Shape): Shape => ({ of: 'list', inner });
const record = (fields: Readonly<Record<string, Shape>>): Shape => ({ of: 'record', fields });

const place = record({ file: text, line: count });
const unitKind = word('function', 'binding', 'load');

const step = record({
  package: text,
  id: text,
  label: text,
  kind: unitKind,
  file: text,
  line: count,
  grade: word('exact', 'name'),
});

const changedUnit = record({
  package: text,
  id: text,
  label: text,
  kind: unitKind,
  changes: list(word('body', 'now_resolves', 'no_longer_resolves', 'resolves_elsewhere')),
  names: list(text),
  before: place,
  after: place,
});

const callSite = record({
  file: text,
  line: count,
  column: count,
  name: text,
  use: word('call', 'read', 'element', 'member', 'import'),
  reach: word('exact', 'name', 'none', 'unresolved'),
  changed: maybe(count),
  reached: count,
  path: list(step),
  openEnds: count,
});

const surface = record({
  change: word('removed_export', 'changed_declaration'),
  specifier: text,
  name: text,
  before: maybe(text),
  after: maybe(text),
  uses: list(place),
});

const dependency = record({
  name: text,
  fromRange: maybe(text),
  toRange: maybe(text),
  fromVersion: maybe(text),
  toVersion: maybe(text),
  followed: flag,
  note: maybe(text),
});

const power = record({
  power: word(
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

const unreadable = record({
  package: text,
  id: text,
  label: text,
  cause: word('computed_call', 'eval', 'dynamic_import', 'not_parsed', 'no_caller'),
  line: count,
});

/** New words go to the end of a list. Any other change needs a new format number in `share.ts`. */
export const RESULT_SHAPE: Shape & { readonly fields: Record<keyof PackageResult, Shape> } = {
  of: 'record',
  fields: {
    version: count,
    package: text,
    from: text,
    to: text,
    kind: word('broken_import', 'reaches', 'may_reach', 'no_path', 'unchanged', 'cannot_read'),
    reason: maybe(
      word(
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
    detail: maybe(text),
    changed: list(changedUnit),
    callSites: list(callSite),
    foundation: list(step),
    surface: list(surface),
    dependencies: list(dependency),
    powers: list(power),
    read: record({
      files: count,
      functions: count,
      unreadable: list(unreadable),
      unparsed: list(text),
      notFollowed: list(text),
    }),
  },
};

/** Numbers, texts and words are never negative, so this can stand for null. */
const NOTHING = -1;

/** Adds every text to the table and returns the value as nested lists of numbers. */
export function pack(shape: Shape, value: unknown, table: Map<string, number>): unknown {
  switch (shape.of) {
    case 'text': {
      const known = table.get(String(value)) ?? table.size;
      table.set(String(value), known);
      return known;
    }
    case 'word':
      return shape.words.indexOf(String(value));
    case 'flag':
      return value === true ? 1 : 0;
    case 'maybe':
      return value === null ? NOTHING : pack(shape.inner, value, table);
    case 'list':
      return (value as readonly unknown[]).map((one) => pack(shape.inner, one, table));
    case 'record': {
      const fields = value as Readonly<Record<string, unknown>>;
      return Object.entries(shape.fields).map(([name, inner]) => pack(inner, fields[name], table));
    }
    default:
      return value;
  }
}

/** Every reader of a link gets the same error, because a wrong link has no further meaning. */
export class DamagedLink extends Error {}

function listOf(value: unknown): readonly unknown[] {
  if (!Array.isArray(value)) throw new DamagedLink('not a list');
  return value;
}

function entryOf(all: readonly string[], index: unknown): string {
  const entry = typeof index === 'number' ? all[index] : undefined;
  if (typeof entry !== 'string') throw new DamagedLink('no such entry');
  return entry;
}

/** The reverse of `pack`. The caller still checks the result against the schema. */
export function unpack(shape: Shape, value: unknown, table: readonly string[]): unknown {
  switch (shape.of) {
    case 'text':
      return entryOf(table, value);
    case 'word':
      return entryOf(shape.words, value);
    case 'flag':
      return value === 1;
    case 'maybe':
      return value === NOTHING ? null : unpack(shape.inner, value, table);
    case 'list':
      return listOf(value).map((one) => unpack(shape.inner, one, table));
    case 'record': {
      const values = listOf(value);
      const fields = Object.entries(shape.fields);
      if (values.length !== fields.length) throw new DamagedLink('wrong number of fields');
      return Object.fromEntries(
        fields.map(([name, inner], index) => [name, unpack(inner, values[index], table)]),
      );
    }
    default:
      return value;
  }
}
