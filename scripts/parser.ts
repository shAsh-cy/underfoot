/**
 * Leaves the reader of Flow types out of the bundled parser. The engine never asks for it, and it
 * is a fifth of the parser. The build stops when the parser no longer looks as expected.
 */
const START = '\nconst reservedTypes = new Set(["_", "any"';
const FLOW = '\nconst flow = superClass => class FlowParserMixin extends superClass {\n';
const END = '\n};\n';
const NAMES = /^(?:const|function|class) (\w+)/gm;

export const PARSER = /@babel\/parser\/lib\/index\.js$/;

export function withoutFlow(source: string): string {
  const [start, flow] = [source.indexOf(START), source.indexOf(FLOW)];
  const end = source.indexOf(END, flow);
  if (start < 0 || flow < start || end < 0) throw new Error('The parser has another layout.');
  const removed = source.slice(start, end + END.length);
  const rest = `${source.slice(0, start)}\nconst flow = superClass => superClass;\n${source.slice(end + END.length)}`;
  const names = [...removed.matchAll(NAMES)].flatMap(([, name]) => name ?? []);
  const used = names.filter((name) => name !== 'flow' && new RegExp(`\\b${name}\\b`).test(rest));
  if (used.length > 0) throw new Error(`The parser still uses ${used.join(', ')}.`);
  return rest;
}
