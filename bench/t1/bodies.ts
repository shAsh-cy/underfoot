/** Changes inside function bodies and at module level. */
import { type Context, planted } from './frame.ts';
import { fn, type Module, moduleOf, type Plant, raw } from './program.ts';

type Sides = readonly [before: string, after: string];

/** The same function with another body, alone in its file. */
function twoBodies(context: Context, [before, after]: Sides, changed: boolean): Plant {
  const { work } = context.names;
  const one = (body: string): readonly Module[] => [
    moduleOf(`${work}.js`, [fn(context.style, work, () => body)]),
  ];
  return planted(context, one(before), one(after), changed ? [work] : []);
}

const pickSides = (variant: number, sides: readonly [Sides, Sides]): Sides =>
  sides[variant === 0 ? 0 : 1];

export const literal = (context: Context): Plant =>
  twoBodies(
    context,
    pickSides(context.variant, [
      ['return n * 3 + 1;', 'return n * 4 + 1;'],
      ["return String(n) + 'px';", "return String(n) + 'em';"],
    ]),
    true,
  );

export const addedBranch = (context: Context): Plant =>
  twoBodies(
    context,
    pickSides(context.variant, [
      ['return n + 2;', 'if (n > 5) {\n    return 0;\n  }\n  return n + 2;'],
      ['return n * 2;', 'return n > 5 ? n : n * 2;'],
    ]),
    true,
  );

export const renameLocals = (context: Context): Plant => {
  const { work } = context.names;
  const one = (param: string, local: string): readonly Module[] => [
    moduleOf(`${work}.js`, [
      fn(context.style, work, () => `const ${local} = ${param} + 1;\n  return ${local} * 2;`, {
        params: param,
      }),
    ]),
  ];
  return planted(context, one('n', 'sum'), one('value', 'total'), []);
};

/** A bundler renames a function in this way when two files use the same name. */
export const renamePrivate = (context: Context): Plant => {
  const { work, low } = context.names;
  const one = (name: string): readonly Module[] => [
    moduleOf(`${low}.js`, [fn('function', name, () => 'return n - 7;', { exported: low })]),
    moduleOf(`${work}.js`, [
      fn(context.style, work, (at) => `return ${at.call(low)}(n) * 2;`, { uses: [low] }),
    ]),
  ];
  return planted(context, one(low), one(`${low}$1`), []);
};

export const formatOnly = (context: Context): Plant =>
  twoBodies(
    context,
    pickSides(context.variant, [
      [
        "const unit = 'px';\n  return n * 16 + unit;",
        '// The width in pixels.\n      const unit = "px"\n\n      return (n * 16) + unit',
      ],
      ['return [n, 1000].join(":");', 'return ([ (n), 1e3, ]).join(\n    /* colon */ ":" );'],
    ]),
    false,
  );

export const defaultArgument = (context: Context): Plant => {
  const { work } = context.names;
  const params = context.variant === 0 ? 'n, step = STEP' : 'n, { step = STEP } = {}';
  const one = (step: string): readonly Module[] => [
    moduleOf(`${work}.js`, [
      fn(context.style, work, () => 'return n + step;', { params: params.replace('STEP', step) }),
    ]),
  ];
  return planted(context, one('2'), one('3'), [work]);
};

export const moduleConstant = (context: Context): Plant => {
  const { work } = context.names;
  const body =
    context.variant === 0 ? 'return Math.min(n, LIMIT);' : 'return LIMIT[n % LIMIT.length] ?? 0;';
  const one = (value: string): readonly Module[] => [
    moduleOf(`${work}.js`, [
      raw('LIMIT', `const LIMIT = ${value};`, { exported: null }),
      fn(context.style, work, () => body, { uses: ['LIMIT'] }),
    ]),
  ];
  const [before, after] = context.variant === 0 ? ['4', '5'] : ['[1, 2]', '[1, 3]'];
  return planted(context, one(before), one(after), ['LIMIT']);
};
