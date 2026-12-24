import { isMap, isScalar, isSeq, parseAllDocuments } from 'yaml';
import type { YamlValue } from '../../src/node/yaml-flow.ts';

/** A value in a form that keeps the order of keys and can be compared. */
export type Plain = string | readonly unknown[];

export function plainOf(value: YamlValue): Plain {
  if (typeof value === 'string') return value;
  return value instanceof Map
    ? ['map', ...[...value].map(([key, inner]) => [key, plainOf(inner)])]
    : ['list', ...[...(value as readonly YamlValue[])].map(plainOf)];
}

/** Text blocks count as empty, because the reader drops what is in them. */
function nodeOf(node: unknown): Plain {
  if (isMap(node)) {
    const pairs = node.items.map(({ key, value }) => [String(nodeOf(key)), nodeOf(value)]);
    return ['map', ...pairs];
  }
  if (isSeq(node)) return ['list', ...node.items.map(nodeOf)];
  if (!isScalar(node) || node.type?.startsWith('BLOCK')) return '';
  return String(node.value ?? '');
}

/** What the `yaml` package reads. Null when it reports an error or not exactly one document. */
export function oracle(text: string): Plain | null {
  const documents = parseAllDocuments(text, { schema: 'failsafe', logLevel: 'silent' });
  const [first] = documents;
  if (first === undefined || 'empty' in documents) return ['map'];
  if (documents.length !== 1 || first.errors.length > 0) return null;
  const plain = nodeOf(first.contents);
  return plain === '' ? ['map'] : plain;
}
