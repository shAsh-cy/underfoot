import { type AstNode, isNode } from './ast.ts';
import { nodesIn, readPattern } from './consumer-pattern.ts';

/** A file whose script is named by a template beside it, which nobody reads. */
export const isComponent = (path: string): boolean => /\.(?:vue|svelte|astro)$/.test(path);

/** Names that a statement at the top of a script declares. */
function declared(statement: AstNode): readonly AstNode[] {
  const inner = isNode(statement.declaration) ? statement.declaration : statement;
  switch (inner.type) {
    case 'ImportDeclaration':
      return nodesIn(inner.specifiers).flatMap((one) => (isNode(one?.local) ? [one.local] : []));
    case 'VariableDeclaration':
      return nodesIn(inner.declarations).flatMap((one) =>
        isNode(one?.id) ? readPattern(one.id).leaves.map(({ target }) => target) : [],
      );
    case 'FunctionDeclaration':
    case 'ClassDeclaration':
      return isNode(inner.id) ? [inner.id] : [];
    default:
      return [];
  }
}

/** The script as if its last line gave every name to the template, which can do anything with it. */
export function withTemplate(program: AstNode): AstNode {
  const body = nodesIn(program.body).filter((one) => one !== null);
  const names = body.flatMap(declared).filter(({ type }) => type === 'Identifier');
  const last = body.at(-1);
  if (last === undefined || names.length === 0) return program;
  const place = { start: last.start, end: last.end, loc: last.loc };
  const callee: AstNode = { ...place, type: 'Identifier', name: 'template' };
  const call: AstNode = {
    ...place,
    type: 'CallExpression',
    callee,
    arguments: names.map((one) => ({ ...one, typeAnnotation: null })),
    optional: false,
  };
  const statement: AstNode = { ...place, type: 'ExpressionStatement', expression: call };
  return { ...program, body: [...body, statement] };
}
