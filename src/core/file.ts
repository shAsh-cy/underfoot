import { type AstNode, isClass, isFunction, nodesAt } from './ast.ts';
import { classParts } from './classes.ts';
import { readStatements } from './frames.ts';
import { createModule } from './inline.ts';
import { hostOf } from './mode.ts';
import { type ParseOutcome, parseFile } from './parse.ts';
import { placeIn } from './place.ts';
import type { FileModel, FileUnit, Frame } from './program.ts';
import { likeEsbuild } from './rolldown.ts';
import { scanBody, scanPart } from './scan.ts';
import { linkNames } from './scope.ts';
import { type Builder, createBuilder } from './units.ts';

type ReadOutcome =
  | { readonly status: 'read'; readonly file: FileModel }
  | { readonly status: 'failed'; readonly why: string };

/** Notes what each part of a unit uses. Units found on the way are added to the queue. */
function scanUnit(builder: Builder, unit: FileUnit): void {
  const naming = { name: unit.name, anonymous: false };
  for (const part of unit.parts) {
    if (isFunction(part)) scanBody(builder, part, unit);
    else if (isClass(part)) {
      for (const one of classParts(part)) scanPart(builder, one, placeIn(unit, naming, 'held'));
    } else {
      const role = unit.kind === 'load' || part !== unit.parts[0] ? 'test' : 'held';
      scanPart(builder, part, placeIn(unit, naming, role));
    }
  }
}

function buildFile(
  path: string,
  text: string,
  parsed: Extract<ParseOutcome, { status: 'parsed' }>,
): FileModel {
  const { comments } = parsed;
  const program: AstNode & { readonly body: readonly AstNode[] } = {
    ...parsed.program,
    body: likeEsbuild(nodesAt(parsed.program, 'body')),
  };
  const esm = program.sourceType === 'module';
  const { root, sites } = linkNames(program, hostOf(text, esm));
  const builder = createBuilder(path, esm);
  const module = createModule(builder, esm, '');
  for (const name of ['exports', 'module']) {
    if (!esm) root.names.get(name)?.sources.unshift({ from: 'host', module, name });
  }
  const frame: Frame = {
    kind: 'module',
    prefix: '',
    load: module.load,
    module,
    units: [],
    isChosen: false,
  };
  readStatements(builder, program.body, frame);
  for (let next = builder.queue.shift(); next !== undefined; next = builder.queue.shift()) {
    scanUnit(builder, next);
  }
  const { units, writes, copies, classes, holders, literals, wrapped, tables, claimed } = builder;
  const parts = { units, writes, copies, classes, holders, literals, wrapped, tables, claimed };
  return { path, text, esm, program, comments, frame, sites, ...parts };
}

/** Turns a JSON file into a module. Offsets in the tree count from the start of this text. */
export const JSON_START = 'module.exports = ';

/** Reads one file on its own. Nothing here depends on any other file. */
export function readFile(path: string, text: string): ReadOutcome {
  const isJson = path.endsWith('.json');
  const outcome: ParseOutcome = parseFile(path, isJson ? `${JSON_START}${text}` : text);
  if (outcome.status === 'failed') return outcome;
  return { status: 'read', file: buildFile(path, text, outcome) };
}
