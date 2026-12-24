import {
  readEntry,
  readInline,
  setOnce,
  type YamlMap,
  YamlRefusal,
  type YamlValue,
} from './yaml-flow.ts';

const MOST_DEPTH = 32;
/** The largest public lockfiles have about a hundred thousand values. */
const MOST_VALUES = 4_000_000;

/**
 * Every space but the plain one, and control characters. pnpm writes none of them, and readers
 * disagree about which of them end a line or a word.
 */
const UNUSUAL = /[^\S ]|\p{Cc}/u;

interface Line {
  readonly indent: number;
  readonly text: string;
}

/** Walks over the lines that hold something. Comments and empty lines are skipped. */
class Lines {
  readonly #source: string;
  #offset = 0;
  #current: Line | null = null;
  #values = 0;

  constructor(source: string) {
    this.#source = source;
  }

  #read(): string | null {
    if (this.#offset >= this.#source.length) return null;
    const found = this.#source.indexOf('\n', this.#offset);
    const end = found === -1 ? this.#source.length : found;
    const line = this.#source.slice(this.#offset, end);
    this.#offset = end + 1;
    return found !== -1 && line.endsWith('\r') ? line.slice(0, -1) : line;
  }

  peek(): Line | null {
    while (this.#current === null) {
      const line = this.#read();
      if (line === null) return null;
      if (/^ *(?:#|$)/.test(line)) continue;
      if (UNUSUAL.test(line)) throw new YamlRefusal('unusual space');
      const text = line.trimStart();
      this.#current = { indent: line.length - text.length, text: text.trimEnd() };
    }
    return this.#current;
  }

  next(): void {
    this.#current = null;
    this.#values += 1;
    if (this.#values > MOST_VALUES) throw new YamlRefusal('too many values');
  }

  /** Treats the rest of a line as a line of its own, for `- key: value`. */
  replace(line: Line): void {
    this.#current = line;
  }

  /** Skips a text block. Its first line, further right than the key, sets the indentation. */
  skipBlock(indent: number): void {
    let least = indent + 1;
    let widest = 0;
    let isFirst = true;
    for (;;) {
      const start = this.#offset;
      const line = this.#read();
      if (line === null) return;
      if (/^ *$/.test(line)) {
        widest = Math.max(widest, line.length);
        continue;
      }
      const at = line.search(/[^ ]/);
      if (at < least) {
        this.#offset = start;
        return;
      }
      if (isFirst && widest > at) throw new YamlRefusal('text block');
      if (isFirst) least = at;
      isFirst = false;
    }
  }
}

const isListLine = ({ text }: Line): boolean => text === '-' || text.startsWith('- ');

/**
 * Brackets and quoted texts. A text without its end goes up to the end of the line, also behind a
 * lone backslash. If it did not match, the search would start again at every quote inside it.
 */
const FLOW_TOKEN = /'(?:[^']|'')*(?:'|$)|"(?:[^"\\]|\\.)*(?:"|\\?$)|[{[\]}]/g;

/** Brackets outside quotes: how many more are opened than closed. */
function openBrackets(text: string): number {
  let open = 0;
  for (const [token] of text.matchAll(FLOW_TOKEN)) {
    if (token === '{' || token === '[') open += 1;
    else if (token === '}' || token === ']') open -= 1;
  }
  return open;
}

/** Inside brackets a line stands further right. Only the closing one may be below its key. */
const isInside = (line: Line, indent: number): boolean =>
  line.indent > indent || (line.indent === indent && /^[}\]]/.test(line.text));

/** Reads a flow collection. Formatters spread it over lines, where a line break is a space. */
function readFlowLines(lines: Lines, start: string, indent: number): YamlValue {
  const parts = [start];
  let open = openBrackets(start);
  while (open > 0) {
    const line = lines.peek();
    if (line === null || !isInside(line, indent) || line.text.includes(' #')) {
      throw new YamlRefusal('open bracket');
    }
    parts.push(line.text);
    open += openBrackets(line.text);
    lines.next();
  }
  return readInline(parts.join(' '));
}

/**
 * The value behind `key:` or `-`. Text blocks hold only messages in the files that are read
 * here. Their content is dropped.
 */
function readValue(lines: Lines, rest: string, indent: number, depth: number): YamlValue {
  if (/^[|>][+-]?$/.test(rest)) {
    lines.skipBlock(indent);
    return '';
  }
  if (/^[{[]/.test(rest)) return readFlowLines(lines, rest, indent);
  if (rest !== '' && !rest.startsWith('#')) return readInline(rest);
  const line = lines.peek();
  return line !== null && line.indent > indent ? readBlock(lines, line.indent, depth + 1) : '';
}

function readMap(lines: Lines, indent: number, depth: number): YamlMap {
  const map = new Map<string, YamlValue>();
  for (let line = lines.peek(); line !== null && line.indent >= indent; line = lines.peek()) {
    if (line.indent > indent) throw new YamlRefusal('indentation');
    const entry = readEntry(line.text);
    if (entry === null) throw new YamlRefusal('not a map');
    lines.next();
    // A list may stand right below its key, without further indentation.
    const next = entry.rest === '' ? lines.peek() : null;
    const value =
      next?.indent === indent && isListLine(next)
        ? readList(lines, indent, depth + 1)
        : readValue(lines, entry.rest, indent, depth);
    setOnce(map, entry.key, value);
  }
  return map;
}

function readItem(lines: Lines, line: Line, depth: number): YamlValue {
  const rest = line.text.slice(1).trimStart();
  const isEntry = rest !== '' && !/^[-?#|>]/.test(rest) && readEntry(rest) !== null;
  if (!isEntry) {
    lines.next();
    return readValue(lines, rest, line.indent, depth);
  }
  const indent = line.indent + line.text.length - rest.length;
  lines.replace({ indent, text: rest });
  return readMap(lines, indent, depth + 1);
}

function readList(lines: Lines, indent: number, depth: number): readonly YamlValue[] {
  const list: YamlValue[] = [];
  for (let line = lines.peek(); line?.indent === indent; line = lines.peek()) {
    if (!isListLine(line)) break;
    list.push(readItem(lines, line, depth));
  }
  return list;
}

function readBlock(lines: Lines, indent: number, depth: number): YamlValue {
  if (depth > MOST_DEPTH) throw new YamlRefusal('too deep');
  const line = lines.peek();
  if (line !== null && /^[{[]/.test(line.text)) {
    lines.next();
    return readFlowLines(lines, line.text, indent - 1);
  }
  return line !== null && isListLine(line)
    ? readList(lines, indent, depth)
    : readMap(lines, indent, depth);
}

/**
 * Reads the part of YAML that pnpm and formatters write: maps and lists by indentation, flow
 * collections and quoted text. Everything else is refused, above all anchors, aliases, tags,
 * merges and duplicate keys. What is accepted means the same to a full YAML reader. See
 * docs/decisions/0021-yaml.md for the reason.
 */
export function parseYaml(source: string): YamlMap {
  const lines = new Lines(source.replace(/^\uFEFF?(?:---\r?\n)?/, ''));
  const first = lines.peek();
  if (first === null) return new Map();
  const value = readBlock(lines, first.indent, 0);
  if (lines.peek() !== null) throw new YamlRefusal('indentation');
  if (!(value instanceof Map)) throw new YamlRefusal('not a map');
  return value;
}
