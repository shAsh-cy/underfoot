import { JSON_START, readFile } from './file.ts';
import type { ExcerptLine, ExcerptOf, PackageFiles } from './model.ts';
import type { FileModel, FileUnit } from './program.ts';
import type { Place } from './result.ts';

interface Line {
  readonly number: number;
  readonly text: string;
  /** The line without comments and white space, because those are no change. */
  readonly code: string;
}

function readPlace(pack: PackageFiles, { file }: Place): FileModel | null {
  const text = pack.files.get(file);
  const outcome = text === undefined ? null : readFile(file, text);
  if (outcome?.status !== 'read') return null;
  // Offsets in the tree of a JSON file count from the start of the module it was made into.
  const start = file.endsWith('.json') ? JSON_START : '';
  return { ...outcome.file, text: `${start}${text}` };
}

const holds = (unit: FileUnit, start: number, end: number): boolean =>
  unit.parts.some((part) => part.start < end && part.end > start);

/** Offsets of the first character of every line, and of the end of the text. */
function startsOf(text: string): readonly number[] {
  const starts = [0];
  for (let at = text.indexOf('\n'); at !== -1; at = text.indexOf('\n', at + 1)) starts.push(at + 1);
  return [...starts, text.length + 1];
}

/** The unit with that name, or else the smallest one around the line. It had another name then. */
function unitAt(model: FileModel, name: string, line: number): FileUnit | null {
  const named = model.units.find((unit) => unit.name === name);
  if (named !== undefined) return named;
  const starts = startsOf(model.text);
  const around = model.units.filter((unit) =>
    holds(unit, starts[line - 1] ?? 0, starts[line] ?? model.text.length),
  );
  const size = ({ parts }: FileUnit): number =>
    parts.reduce((sum, part) => sum + part.end - part.start, 0);
  return around.sort((left, right) => size(left) - size(right))[0] ?? null;
}

/** The text with blanks in place of comments, so that offsets stay the same. */
function codeOf({ text, comments }: FileModel): string {
  const parts: string[] = [];
  let end = 0;
  for (const comment of comments) {
    parts.push(text.slice(end, comment.start));
    parts.push(text.slice(comment.start, comment.end).replace(/[^\n]/g, ' '));
    end = comment.end;
  }
  return parts.join('') + text.slice(end);
}

function linesOf(model: FileModel, unit: FileUnit): readonly Line[] {
  const code = codeOf(model);
  const starts = startsOf(model.text);
  const isJson = model.path.endsWith('.json');
  return starts.slice(0, -1).flatMap((start, index) => {
    const end = (starts[index + 1] ?? start) - 1;
    if (!holds(unit, start, end + 1)) return [];
    const from = isJson && index === 0 ? JSON_START.length : start;
    const [text, plain] = [model.text.slice(from, end), code.slice(from, end)];
    return [{ number: index + 1, text: text.trimEnd(), code: plain.replace(/\s+/g, '') }];
  });
}

/** The longest list of lines that both versions have in the same order takes this much work. */
const MOST_CELLS = 4_000_000;

/** Marks the lines of both sides that belong to such a list. */
function sharedLines(before: readonly Line[], after: readonly Line[]): ReadonlySet<Line> {
  const width = after.length + 1;
  const lengths = new Uint32Array((before.length + 1) * width);
  const at = (row: number, column: number): number => lengths[row * width + column] ?? 0;
  for (let row = before.length - 1; row >= 0; row -= 1) {
    for (let column = after.length - 1; column >= 0; column -= 1) {
      const isSame = before[row]?.code === after[column]?.code;
      const best = Math.max(at(row + 1, column), at(row, column + 1));
      lengths[row * width + column] = isSame ? at(row + 1, column + 1) + 1 : best;
    }
  }
  const shared = new Set<Line>();
  let [row, column] = [0, 0];
  for (;;) {
    const [old, now] = [before[row], after[column]];
    if (old === undefined || now === undefined) return shared;
    if (old.code === now.code) {
      shared.add(old).add(now);
      row += 1;
      column += 1;
    } else if (at(row + 1, column) >= at(row, column + 1)) row += 1;
    else column += 1;
  }
}

/** Without the work: a line counts as kept when the other version has it anywhere. */
function knownLines(before: readonly Line[], after: readonly Line[]): ReadonlySet<Line> {
  const [old, now] = [before, after].map((lines) => new Set(lines.map(({ code }) => code)));
  return new Set([
    ...before.filter(({ code }) => now?.has(code)),
    ...after.filter(({ code }) => old?.has(code)),
  ]);
}

const toExcerpt = (lines: readonly Line[], kept: ReadonlySet<Line>): readonly ExcerptLine[] =>
  lines.map((line) => ({
    number: line.number,
    text: line.text,
    changed: line.code !== '' && !kept.has(line),
  }));

/** Shows one changed unit in both versions, with the lines marked that differ in code. */
export const excerptOf: ExcerptOf = (before, after, changed) => {
  const old = readPlace(before, changed.before);
  const now = readPlace(after, changed.after);
  if (old === null || now === null) return null;
  const name = changed.id.slice(changed.id.indexOf('#') + 1);
  const newUnit = now.units.find((unit) => unit.name === name);
  const oldUnit = unitAt(old, name, changed.before.line);
  if (newUnit === undefined || oldUnit === null) return null;
  const lines = [linesOf(old, oldUnit), linesOf(now, newUnit)] as const;
  const isSmall = lines[0].length * lines[1].length <= MOST_CELLS;
  const kept = isSmall ? sharedLines(...lines) : knownLines(...lines);
  return { before: toExcerpt(lines[0], kept), after: toExcerpt(lines[1], kept) };
};
