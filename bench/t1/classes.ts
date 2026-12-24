/** Changes in members of classes and objects. */
import { type Context, heldPlant, planted } from './frame.ts';
import { type Declaration, fn, type Module, moduleOf, type Plant, raw } from './program.ts';

const lines = (...parts: readonly string[]): string => parts.join('\n');

/** Calls the constructor and reads a plain property that it set. */
function maker({ names, style }: Context): Declaration {
  const { work, type } = names;
  return fn(style, work, (at) => `return new ${at.value(type)}(n).total;`, { uses: [type] });
}

/** A class whose constructor uses the member, so that `new` leads to it through `this`. */
function typeText(name: string, start: string, member: string): string {
  return lines(
    `class ${name} {`,
    '  constructor(n) {',
    '    this.n = n;',
    `    this.total = ${start};`,
    '  }',
    `  ${member}`,
    '}',
  );
}

/** A plant in one member of one class. Variant 0 enters by `new`, variant 1 by an object. */
function memberPlant(
  context: Context,
  memberText: (factor: number) => string,
  read: string,
  use: string,
): Plant {
  const { names, variant } = context;
  const { type, member, work } = names;
  const one = (factor: number): readonly Module[] => {
    const start = variant === 0 ? `this.${read}` : 'n + 1';
    const file = moduleOf(`${type.toLowerCase()}.js`, [
      raw(type, typeText(type, start, memberText(factor))),
    ]);
    return variant === 0 ? [file, moduleOf(`${work}.js`, [maker(context)])] : [file];
  };
  const changed = `${type}.${member}`;
  if (variant === 0) return planted(context, one(2), one(3), [changed], { publics: [type] });
  return heldPlant(context, one(2), one(3), use, changed);
}

export function classMethod(context: Context): Plant {
  const { member } = context.names;
  const text = (factor: number): string => `${member}(n) {\n    return n * ${factor};\n  }`;
  return memberPlant(context, text, `${member}(n)`, `${member}(9)`);
}

export function getter(context: Context): Plant {
  const { member, work, low } = context.names;
  const text = (factor: number): string => `get ${member}() {\n    return this.n * ${factor};\n  }`;
  if (context.variant < 2) return memberPlant(context, text, member, member);
  const one = (value: number): readonly Module[] => [
    moduleOf(`${work}.js`, [
      raw(low, `const ${low} = {\n  get ${member}() {\n    return ${value};\n  },\n};`, {
        exported: null,
      }),
      fn(context.style, work, () => `return n + ${low}.${member};`, { uses: [low] }),
    ]),
  ];
  return planted(context, one(3), one(4), [`${low}.${member}`]);
}

/** The changed method belongs to the base class, which lives in another file. */
export function baseMethod(context: Context): Plant {
  const { names, variant } = context;
  const { type, base, member, second, work } = names;
  const baseText = (factor: number): string =>
    lines(`class ${base} {`, `  ${member}(n) {`, `    return n * ${factor};`, '  }', '}');
  const start = variant === 0 ? `this.${member}(n)` : 'n + 1';
  const own =
    variant === 0
      ? `${second}() {\n    return 1;\n  }`
      : `${second}(n) {\n    return super.${member}(n) + 1;\n  }`;
  const one = (factor: number): readonly Module[] => {
    const files = [
      moduleOf(`${base.toLowerCase()}.js`, [raw(base, baseText(factor))]),
      moduleOf(`${type.toLowerCase()}.js`, [
        raw(
          type,
          (at) =>
            typeText(`${type} extends ${at.value(base)}`, start, own).replace(
              '    this.n = n;',
              '    super();\n    this.n = n;',
            ),
          { uses: [base] },
        ),
      ]),
    ];
    return variant === 0 ? [...files, moduleOf(`${work}.js`, [maker(context)])] : files;
  };
  const changed = `${base}.${member}`;
  if (variant === 0) return planted(context, one(2), one(3), [changed], { publics: [type] });
  return heldPlant(context, one(2), one(3), `${second}(9)`, changed);
}
