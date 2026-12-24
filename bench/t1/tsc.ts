/** The form that `tsc` gives a program with `module: commonjs`, written by hand. */
import { type Declaration, type Module, ownerOf, type Program, type Writer } from './program.ts';
import type { Files, Form } from './shapes.ts';
import { specifier } from './shapes.ts';

const HELPERS = `var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __exportStar = (this && this.__exportStar) || function(m, exports) {
    for (var p in m) if (p !== "default" && !Object.prototype.hasOwnProperty.call(exports, p)) __createBinding(exports, m, p);
};`;
const MARK = 'Object.defineProperty(exports, "__esModule", { value: true });';

const isHoisted = (one: Declaration): boolean => one.text(NOTHING).startsWith('function');
const NOTHING: Writer = { call: (name) => name, value: (name) => name };

const handleOf = (file: string): string =>
  `${file.slice(file.lastIndexOf('/') + 1).replace(/[^\w$]/g, '_')}_1`;

function voids(names: readonly string[]): readonly string[] {
  return names.length === 0
    ? []
    : [
        `${[...names]
          .reverse()
          .map((name) => `exports.${name}`)
          .join(' = ')} = void 0;`,
      ];
}

function passOn(module: string, name: string, as: string, from: string): readonly string[] {
  const handle = handleOf(from);
  return [
    `var ${handle} = require("${specifier(module, from)}");`,
    `Object.defineProperty(exports, "${as}", { enumerable: true, get: function () { return ${handle}.${name}; } });`,
  ];
}

function writerOf(program: Program, module: Module): Writer {
  const place = (name: string): string | null => {
    const owner = ownerOf(program.modules, name);
    if (owner !== null) return owner === module ? null : owner.file;
    return module.forgotten.includes(name) ? `${name.toLowerCase()}.js` : null;
  };
  const value = (name: string): string => {
    const file = place(name);
    return file === null ? name : `${handleOf(file)}.${name}`;
  };
  return { value, call: (name) => (place(name) === null ? name : `(0, ${value(name)})`) };
}

function renderModule(program: Program, module: Module): string {
  const exported = module.declarations.filter((one) => one.exported !== null);
  const late = exported.filter((one) => !isHoisted(one));
  const files = new Set(
    module.declarations
      .flatMap((one) => one.uses)
      .filter((name) => !module.forgotten.includes(name))
      .map((name) => ownerOf(program.modules, name))
      .flatMap((owner) => (owner === null || owner === module ? [] : [owner.file])),
  );
  const at = writerOf(program, module);
  return `${[
    '"use strict";',
    MARK,
    ...voids([
      ...late.map((one) => one.exported ?? one.name),
      ...module.reexports.map(({ as }) => as),
    ]),
    ...exported.filter(isHoisted).map((one) => `exports.${one.exported} = ${one.name};`),
    ...[...files].map(
      (file) => `const ${handleOf(file)} = require("${specifier(module.file, file)}");`,
    ),
    ...module.reexports.flatMap(({ name, as }) =>
      passOn(module.file, name, as, ownerOf(program.modules, name)?.file ?? ''),
    ),
    ...module.declarations.flatMap((one) => [
      one.text(at),
      ...(late.includes(one) ? [`exports.${one.exported} = ${one.name};`] : []),
    ]),
  ].join('\n')}\n`;
}

export function typeScript(program: Program, form: Form): Files {
  const items = program.publics.map(
    ({ name }) => [name, ownerOf(program.modules, name)?.file ?? ''] as const,
  );
  const files = [...new Set(items.map(([, file]) => file))];
  const entry = form.star
    ? ['"use strict";', HELPERS, MARK].concat(
        files.map((file) => `__exportStar(require("./${file}"), exports);`),
      )
    : ['"use strict";', MARK, ...voids(items.map(([name]) => name))].concat(
        items.flatMap(([name, file]) => passOn('index.js', name, name, file)),
      );
  return {
    'index.js': `${entry.join('\n')}\n`,
    ...Object.fromEntries(program.modules.map((one) => [one.file, renderModule(program, one)])),
  };
}
