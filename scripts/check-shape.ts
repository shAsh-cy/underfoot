/** Limits that the linter does not have: cyclomatic complexity, function length, file length. */
import { type AstNode, childNodes, nameOf } from '../src/core/ast.ts';
import { parseFile } from '../src/core/parse.ts';
import { report, trackedFiles } from './files.ts';

const MOST_BRANCHES = 10;
const MOST_FUNCTION_LINES = 50;
const MOST_FILE_LINES = 300;

const SOURCE = /^(?:src|site|bench|scripts|test)\/.*\.(?:ts|mjs)$/;
const SKIPPED = /(?:\/fixtures\/|^bench\/t\d\/scripts\/|\/dist\/)/;
const FUNCTION = /^(?:FunctionDeclaration|FunctionExpression|ArrowFunctionExpression)$/;
const BRANCH =
  /^(?:IfStatement|ConditionalExpression|LogicalExpression|ForStatement|ForInStatement|ForOfStatement|WhileStatement|DoWhileStatement|CatchClause)$/;

function branchesOf(node: AstNode): number {
  let total = BRANCH.test(node.type) || (node.type === 'SwitchCase' && node.test !== null) ? 1 : 0;
  for (const child of childNodes(node)) if (!FUNCTION.test(child.type)) total += branchesOf(child);
  return total;
}

function* functionsIn(node: AstNode, parent: AstNode | null): Generator<[AstNode, string]> {
  if (FUNCTION.test(node.type)) {
    yield [node, nameOf(node.id) ?? nameOf(parent?.id) ?? nameOf(parent?.key) ?? 'anonymous'];
  }
  for (const child of childNodes(node)) yield* functionsIn(child, node);
}

const linesOf = (text: string): number => text.trimEnd().split('\n').length;

function problemsIn(path: string, text: string): readonly string[] {
  const problems: string[] = [];
  const lines = linesOf(text);
  if (lines > MOST_FILE_LINES) problems.push(`${path} has ${lines} lines`);
  const outcome = parseFile(path, text);
  if (outcome.status === 'failed') return [...problems, `${path} does not parse`];
  for (const [node, name] of functionsIn(outcome.program, null)) {
    const at = `${path}:${node.loc.start.line} ${name}`;
    const branches = 1 + branchesOf(node);
    if (branches > MOST_BRANCHES) problems.push(`${at} has complexity ${branches}`);
    const length = linesOf(text.slice(node.start, node.end));
    if (length > MOST_FUNCTION_LINES && !path.startsWith('test/')) {
      problems.push(`${at} has ${length} lines`);
    }
  }
  return problems;
}

const sources = trackedFiles().filter(({ path }) => SOURCE.test(path) && !SKIPPED.test(path));
report(
  'shape',
  sources.flatMap(({ path, text }) => problemsIn(path, text)),
);
