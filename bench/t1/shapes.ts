/** The forms that a program takes when it is published without a bundler. */
import path from 'node:path';
import {
  type Declaration,
  finalName,
  type Module,
  ownerOf,
  type Program,
  type Writer,
} from './program.ts';

export type Files = Readonly<Record<string, string>>;

/** Choices that change the form and not the meaning. */
export interface Form {
  /** Passes everything on with a star instead of a list of names. */
  readonly star: boolean;
}

interface Import {
  readonly name: string;
  readonly file: string;
}

const lines = (parts: readonly string[]): string =>
  `${parts.filter((one) => one !== '').join('\n')}\n`;

export function specifier(from: string, to: string): string {
  const relative = path.posix.relative(path.posix.dirname(from), to);
  return relative.startsWith('.') ? relative : `./${relative}`;
}

/** What a module must import, in the order in which its declarations use it. */
function importsOf(program: Program, module: Module): readonly Import[] {
  const names = new Set(module.declarations.flatMap((one) => one.uses));
  return [...names].flatMap((name) => {
    const owner = ownerOf(program.modules, name);
    if (owner === null || owner === module || module.forgotten.includes(name)) return [];
    return [{ name, file: specifier(module.file, owner.file) }];
  });
}

const plain: Writer = { call: (name) => name, value: (name) => name };

const textsOf = (module: Module, at: Writer): readonly string[] =>
  module.declarations.map((one) => one.text(at));

const pair = (name: string, as: string, separator: string): string =>
  name === as ? name : `${name}${separator}${as}`;

/** Half of the packages write `export` in front of a declaration, the others list names. */
function withExport(one: Declaration, form: Form): readonly string[] {
  const { name, exported } = one;
  const text = one.text(plain);
  if (exported === null) return [text];
  if (form.star && exported === name) return [`export ${text}`];
  return [text, `export { ${pair(name, exported, ' as ')} };`];
}

const exportedOf = (module: Module): readonly Declaration[] =>
  module.declarations.filter((one) => one.exported !== null);

/** One line for each module that the entry passes names on from. */
function entryOf(
  program: Program,
  star: string,
  named: (from: string, names: readonly string[]) => string,
): readonly string[] {
  const byFile = Map.groupBy(
    program.publics,
    ({ name }) => ownerOf(program.modules, name)?.file ?? '',
  );
  return [...byFile].map(([file, items]) =>
    star === ''
      ? named(
          `./${file}`,
          items.map(({ name }) => name),
        )
      : star.replace('FROM', `./${file}`),
  );
}

export function esm(program: Program, form: Form): Files {
  const render = (module: Module): string =>
    lines([
      ...importsOf(program, module).map(({ name, file }) => `import { ${name} } from '${file}';`),
      ...module.reexports.map(({ name, as }) => {
        const owner = ownerOf(program.modules, name)?.file ?? '';
        return `export { ${pair(name, as, ' as ')} } from '${specifier(module.file, owner)}';`;
      }),
      ...module.declarations.flatMap((one) => withExport(one, form)),
    ]);
  const entry = entryOf(
    program,
    form.star ? "export * from 'FROM';" : '',
    (from, names) => `export { ${names.join(', ')} } from '${from}';`,
  );
  return {
    'index.js': lines(entry),
    ...Object.fromEntries(program.modules.map((one) => [one.file, render(one)])),
  };
}

export function commonJs(program: Program, form: Form): Files {
  const render = (module: Module): string =>
    lines([
      "'use strict';",
      ...importsOf(program, module).map(
        ({ name, file }) => `const { ${name} } = require('${file}');`,
      ),
      ...textsOf(module, plain),
      ...module.reexports.map(({ name, as }) => {
        const owner = ownerOf(program.modules, name)?.file ?? '';
        return `exports.${as} = require('${specifier(module.file, owner)}').${name};`;
      }),
      form.star
        ? ''
        : exportedOf(module)
            .map(({ name, exported }) => `exports.${exported} = ${name};`)
            .join('\n'),
      form.star && exportedOf(module).length > 0
        ? `module.exports = { ${exportedOf(module)
            .map(({ name, exported }) => pair(exported ?? name, name, ': '))
            .join(', ')} };`
        : '',
    ]);
  const items = program.publics.map(
    ({ name }) => [name, `./${ownerOf(program.modules, name)?.file}`] as const,
  );
  const entry = form.star
    ? [`module.exports = {`, ...items.map(([, from]) => `  ...require('${from}'),`), '};']
    : items.map(([name, from]) => `exports.${name} = require('${from}').${name};`);
  return {
    'index.js': lines(["'use strict';", ...entry]),
    ...Object.fromEntries(program.modules.map((one) => [one.file, render(one)])),
  };
}

/** One factory that holds the whole program, behind the usual test for a module system. */
export function umd(program: Program): Files {
  const at: Writer = {
    call: (name) => finalName(program.modules, name),
    value: (name) => finalName(program.modules, name),
  };
  const api = program.publics.map(
    ({ name, as }) => `    ${pair(as, finalName(program.modules, name), ': ')},`,
  );
  return {
    'dist/index.js': lines([
      '(function (root, factory) {',
      "  if (typeof define === 'function' && define.amd) {",
      '    define([], factory);',
      "  } else if (typeof module === 'object' && module.exports) {",
      '    module.exports = factory();',
      '  } else {',
      '    root.planted = factory();',
      '  }',
      "})(typeof self !== 'undefined' ? self : this, function () {",
      "  'use strict';",
      ...program.modules.flatMap((one) => textsOf(one, at)),
      '  return {',
      ...api,
      '  };',
      '});',
    ]),
  };
}
