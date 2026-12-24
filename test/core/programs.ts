import * as fc from 'fast-check';
import type { Files } from './support.ts';

/** A function of a generated program. It calls other functions by their number. */
export interface FunctionSpec {
  readonly form: 'declaration' | 'arrow' | 'expression';
  readonly params: number;
  readonly literal: number;
  readonly hasBranch: boolean;
  readonly calls: readonly number[];
}

/** The functions of each module. A function has one number in the whole program. */
export type ProgramSpec = readonly (readonly FunctionSpec[])[];

/** How the same program is written down. None of this changes what it does. */
export interface Style {
  readonly quote: '"' | "'" | '`';
  readonly indent: string;
  readonly local: string;
  readonly isReversed: boolean;
  readonly hasComments: boolean;
  readonly hasParens: boolean;
}

export const PLAIN: Style = {
  quote: "'",
  indent: '  ',
  local: 'value',
  isReversed: false,
  hasComments: false,
  hasParens: false,
};

const functionSpec = fc.record({
  form: fc.constantFrom('declaration', 'arrow', 'expression'),
  params: fc.nat(3),
  literal: fc.nat(1000),
  hasBranch: fc.boolean(),
  calls: fc.array(fc.nat(11), { maxLength: 3 }),
} as const);

export const programs: fc.Arbitrary<ProgramSpec> = fc.array(
  fc.array(functionSpec, { minLength: 1, maxLength: 4 }),
  { minLength: 1, maxLength: 3 },
);

export const styles: fc.Arbitrary<Style> = fc.record({
  quote: fc.constantFrom('"', "'", '`'),
  indent: fc.constantFrom('', '  ', '\t'),
  local: fc.constantFrom('value', 'item', 'a$', '_x'),
  isReversed: fc.boolean(),
  hasComments: fc.boolean(),
  hasParens: fc.boolean(),
} as const);

export const nameOf = (index: number): string => `run${index}`;

export const countOf = (program: ProgramSpec): number => program.flat().length;

/** The functions that one function calls. Numbers wrap around, so that all of them exist. */
export const callsOf = (program: ProgramSpec, index: number): readonly number[] => {
  const calls = program.flat()[index]?.calls ?? [];
  return [...new Set(calls.map((one) => one % countOf(program)))];
};

/** The functions that run when one function is called, found without the engine. */
export function runBy(program: ProgramSpec, start: number): ReadonlySet<number> {
  const found = new Set([start]);
  for (const index of found) for (const next of callsOf(program, index)) found.add(next);
  return found;
}

function bodyOf(spec: FunctionSpec, calls: readonly number[], style: Style): readonly string[] {
  const { quote, local, hasParens, hasComments } = style;
  const text = `${quote}text ${spec.literal}${quote}`;
  const called = calls.map((index) => {
    const call = `${nameOf(index)}(${local}0)`;
    return `${local}0 += ${hasParens ? `(${call})` : call};`;
  });
  return [
    ...(hasComments ? ['// Says nothing about what runs.'] : []),
    `let ${local}0 = ${text};`,
    ...(spec.hasBranch ? [`if (${local}0.length > ${spec.literal}) return ${local}0;`] : []),
    ...called,
    `return ${local}0${hasComments ? ' /* the end */' : ''};`,
  ];
}

function writeFunction(program: ProgramSpec, index: number, style: Style): string {
  const spec = program.flat()[index];
  if (spec === undefined) return '';
  const params = Array.from({ length: spec.params }, (_, at) => `${style.local}In${at}`).join(', ');
  const body = bodyOf(spec, callsOf(program, index), style).map((line) => style.indent + line);
  const block = `{\n${body.join('\n')}\n}`;
  const name = nameOf(index);
  if (spec.form === 'declaration') return `export function ${name}(${params}) ${block}`;
  if (spec.form === 'arrow') return `export const ${name} = (${params}) => ${block};`;
  return `export const ${name} = function (${params}) ${block};`;
}

/** Writes a program as ES modules, with an entry that exports everything. */
export function write(program: ProgramSpec, style: Style = PLAIN): Files {
  let next = 0;
  const numbers = program.map((module) => module.map(() => next++));
  const homeOf = (index: number): number => numbers.findIndex((list) => list.includes(index));
  const files = numbers.map((own, at) => {
    const wanted = new Set(own.flatMap((index) => callsOf(program, index)));
    const imports = [...wanted]
      .filter((index) => !own.includes(index))
      .map((index) => `import { ${nameOf(index)} } from './part${homeOf(index)}.js';`);
    const functions = own.map((index) => writeFunction(program, index, style));
    if (style.isReversed) functions.reverse();
    return [`part${at}.js`, [...imports, ...functions].join('\n\n')] as const;
  });
  const index = program.map((_, at) => `export * from './part${at}.js';`).join('\n');
  return { ...Object.fromEntries(files), 'index.js': index };
}

/** The same program with another number in one function. */
export const withLiteral = (program: ProgramSpec, index: number): ProgramSpec => {
  let next = 0;
  return program.map((module) =>
    module.map((spec) => (next++ === index ? { ...spec, literal: spec.literal + 1 } : spec)),
  );
};
