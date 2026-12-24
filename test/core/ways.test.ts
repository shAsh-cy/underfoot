import { describe, expect, it } from 'vitest';
import { analyze } from '../../src/core/analyze.ts';
import { type Files, finish, versionsOf } from './support.ts';

/** `open` of the child differs between the versions, and the box has a method of that name too. */
const SAMPLE = `
class Child { open(n) { return n + 'OLD'; } get(n) { return n + 'OLD'; } map(n) { return n + 'OLD'; } }
class Box {
  constructor() { this.child = new Child(); this.all = [new Child()]; }
  open(n) { return n; }
  get(n) { return n; }
  next() { return new Child(); }
  self() { return this; }
}
class Big extends Box { open(n) { return n + 'OLD'; } }
exports.Box = Box;
exports.Big = Big;
exports.box = () => new Box();
exports.plain = () => 'text';
exports.list = () => [new Child()];
exports.later = () => new Promise((done) => done(new Child()));
exports.soon = async () => new Child();
exports.each = (run) => run(new Child());
exports.each.open = () => 1;`;

/** What the last use in a line of code reaches. */
function reachOf(code: string, path = 'app.mjs', files: Files = { 'index.js': SAMPLE }): string {
  const text = `import { Box, Big, box, plain, list, later, soon, each } from 'sample';\n${code}\n`;
  const [before, after] = versionsOf(files);
  const consumer = { kind: 'files', files: [{ path, text }], aliases: [] } as const;
  const input = { before, after, consumer, dependencies: [], dependencyChanges: [] };
  const { callSites } = finish(analyze(input, { now: () => 0, budgetMs: 1000 }));
  const last = callSites.filter((site) => site.line > 1).at(-1);
  return `${last?.name} ${last?.reach}`;
}

describe('members of values that came out of the package', () => {
  it.each([
    ['a property', 'const a = new Box();\na.child.open(1);', 'a.child.open exact'],
    ['a result', 'const a = new Box();\na.next().open(1);', 'a.next().open exact'],
    ['the result of a function', 'box().child.open(1);', 'box().child.open exact'],
    ['a promise', '(await soon()).open(1);', 'soon().open exact'],
    ['a callback of a promise', 'soon().then((a) =>\na.open(1));', 'a.open exact'],
    ['itself', 'new Big().self().open(1);', 'Big().self().open exact'],
    [
      'one that a class of the user inherits',
      'class A extends Box { run() {\nthis.child.open(1); } }',
      'this.child.open exact',
    ],
    [
      'a part that is taken out',
      'const { child } = new Box();\nchild.open(1);',
      'child.open exact',
    ],
  ])('follows %s', (_, code, expected) => {
    expect(reachOf(code)).toBe(expected);
  });

  it.each([
    ['an element', 'list()[0].open(1);', 'list()[0].open name'],
    ['an element with a computed index', 'const i = 0;\nlist()[i].open(1);', 'list()[].open name'],
    ['an element of a member', 'new Box().all[0].open(1);', 'Box().all[0].open name'],
    ['an element that a method gives', 'list().pop().open(1);', 'list().pop().open name'],
    ['an element in a callback', 'list().forEach((a) =>\na.open(1));', 'a.open name'],
    ['an element in a loop', 'for (const a of list())\na.open(1);', 'a.open name'],
    ['the argument of a callback', 'each((a) =>\na.open(1));', 'a.open name'],
    ['a promise that is made by hand', '(await later()).open(1);', 'later().open name'],
    ['a common name on such a promise', '(await later()).get(1);', 'later().get name'],
  ])('looks by name for the member of %s', (_, code, expected) => {
    expect(reachOf(code)).toBe(expected);
  });

  it.each([
    ['the box itself', 'new Box().open(1);', 'Box().open none'],
    ['the box that gives itself back', 'new Box().self().open(1);', 'Box().self().open none'],
    ['a list', 'list().map(String);', 'list().map none'],
    ['a text', 'plain().map(String);', 'plain().map none'],
  ])('does not mix up members of %s', (_, code, expected) => {
    expect(reachOf(code)).toBe(expected);
  });

  it('counts every way on which a value can come', () => {
    const code = 'let a = new Box();\nif (Math.random() > 0.5) a = a.child;\na.open(1);';
    expect(reachOf(code)).toBe('a.open exact');
  });

  it('counts methods of derived classes for a value that is known by its type', () => {
    const code = 'export function run(a: Box) {\nreturn a.open(1); }';
    expect(reachOf(code, 'app.ts')).toBe('a.open name');
  });

  it('ends on a list that is walked without an end', () => {
    const code = 'let a = new Box();\nwhile (a) a = a.child || a.next();\na.open(1);';
    expect(reachOf(code)).toBe('a.open exact');
  });
});
