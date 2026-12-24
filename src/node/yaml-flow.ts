/** A value of the YAML that is read here. Every scalar stays text. */
export type YamlValue = string | readonly YamlValue[] | YamlMap;
export type YamlMap = ReadonlyMap<string, YamlValue>;

/** The text is not in the small part of YAML that is read here. */
export class YamlRefusal extends Error {
  constructor(why: string) {
    super(why);
    this.name = 'YamlRefusal';
  }
}

const MOST_FLOW_DEPTH = 8;
/** YAML allows no longer keys without a question mark in front. */
const MOST_KEY_LENGTH = 1024;
/** First characters that can start plain text. Anchors, aliases and tags start with others. */
const PLAIN_START = /^(?:[^\s\-?:,[\]{}#&*!|>'"%@`]|-[A-Za-z0-9.])/;

/** Adds a key once. Tools disagree about the second one, and `<<` would merge another map. */
export function setOnce(map: Map<string, YamlValue>, key: string, value: YamlValue): void {
  if (map.has(key)) throw new YamlRefusal('duplicate key');
  if (key === '<<' || key.length > MOST_KEY_LENGTH) throw new YamlRefusal('unusual key');
  map.set(key, value);
}

interface Read<Value> {
  readonly value: Value;
  /** Offset behind the value. */
  readonly end: number;
}

const skipSpaces = (text: string, at: number): number => {
  let end = at;
  while (text[end] === ' ') end += 1;
  return end;
};

function readSingleQuoted(text: string, at: number): Read<string> {
  let from = at + 1;
  for (;;) {
    const quote = text.indexOf("'", from);
    if (quote === -1) throw new YamlRefusal('open quote');
    if (text[quote + 1] !== "'") {
      return { value: text.slice(at + 1, quote).replaceAll("''", "'"), end: quote + 1 };
    }
    from = quote + 2;
  }
}

function readDoubleQuoted(text: string, at: number): Read<string> {
  let end = at + 1;
  while (end < text.length && text[end] !== '"') end += text[end] === '\\' ? 2 : 1;
  if (end >= text.length) throw new YamlRefusal('open quote');
  try {
    // JSON knows fewer escapes than YAML and reads the shared ones in the same way.
    const value: unknown = JSON.parse(text.slice(at, end + 1));
    return { value: String(value), end: end + 1 };
  } catch {
    throw new YamlRefusal('escape');
  }
}

/** Plain text up to `end`, which must mean the same to every YAML reader. */
function plain(text: string): string {
  const value = text.trimEnd();
  if (!PLAIN_START.test(value) || /:(?: |$)| #|^\.\.\.(?: |$)/.test(value))
    throw new YamlRefusal('plain text');
  return value;
}

function readPlainInFlow(text: string, at: number, isKey: boolean): Read<string> {
  const stop = isKey ? /:(?=[ ,[\]{}])|[,[\]{}]/g : /[,[\]{}]/g;
  stop.lastIndex = at;
  const end = stop.exec(text)?.index ?? text.length;
  return { value: plain(text.slice(at, end)), end };
}

function readFlowScalar(text: string, at: number, isKey: boolean): Read<string> {
  if (text[at] === "'") return readSingleQuoted(text, at);
  return text[at] === '"' ? readDoubleQuoted(text, at) : readPlainInFlow(text, at, isKey);
}

function readFlowValue(text: string, at: number, depth: number): Read<YamlValue> {
  if (depth > MOST_FLOW_DEPTH) throw new YamlRefusal('too deep');
  if (text[at] === '{') return readFlowMap(text, at, depth);
  return text[at] === '[' ? readFlowList(text, at, depth) : readFlowScalar(text, at, false);
}

/** Reads items up to the closing bracket. The last one may have a comma behind it. */
function readItems(text: string, at: number, close: string, item: (at: number) => number): number {
  let next = skipSpaces(text, at + 1);
  if (text[next] === close) return next + 1;
  for (;;) {
    next = skipSpaces(text, item(next));
    if (text[next] === close) return next + 1;
    if (text[next] !== ',') throw new YamlRefusal('flow');
    next = skipSpaces(text, next + 1);
    if (text[next] === close) return next + 1;
  }
}

function readFlowMap(text: string, at: number, depth: number): Read<YamlMap> {
  const map = new Map<string, YamlValue>();
  const end = readItems(text, at, '}', (start) => {
    const key = readFlowScalar(text, start, true);
    if (text[key.end] !== ':' || text[key.end + 1] !== ' ') throw new YamlRefusal('flow');
    const value = readFlowValue(text, skipSpaces(text, key.end + 1), depth + 1);
    setOnce(map, key.value, value.value);
    return value.end;
  });
  return { value: map, end };
}

function readFlowList(text: string, at: number, depth: number): Read<readonly YamlValue[]> {
  const list: YamlValue[] = [];
  const end = readItems(text, at, ']', (start) => {
    const { value, end: next } = readFlowValue(text, start, depth + 1);
    list.push(value);
    return next;
  });
  return { value: list, end };
}

/** Nothing or a comment may follow a value that ends by itself. */
const isRest = (text: string): boolean => /^(?: *| +#.*)$/.test(text);

/** Reads a value that stands on one line. */
export function readInline(text: string): YamlValue {
  if (!/^['"{[]/.test(text)) return plain(text.replace(/ #.*$/, ''));
  const { value, end } = readFlowValue(text, 0, 0);
  if (!isRest(text.slice(end))) throw new YamlRefusal('text after a value');
  return value;
}

export interface InlineEntry {
  readonly key: string;
  /** What follows the colon, without leading spaces. */
  readonly rest: string;
}

/** Splits `key: value`. Null when the line holds no key. */
export function readEntry(text: string): InlineEntry | null {
  if (/^['"]/.test(text)) {
    const { value, end } = readFlowScalar(text, 0, true);
    const rest = /^:(?: +(.*))?$/.exec(text.slice(end));
    return rest === null ? null : { key: value, rest: rest[1] ?? '' };
  }
  const colon = /:(?= |$)/.exec(text)?.index;
  if (colon === undefined || /^[{[]/.test(text) || text.slice(0, colon).includes(' #')) return null;
  return { key: plain(text.slice(0, colon)), rest: text.slice(colon + 1).trimStart() };
}
