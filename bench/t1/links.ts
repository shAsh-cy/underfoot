/** Changes in what a name leads to, while the functions around it stay as they are. */
import { type Context, planted } from './frame.ts';
import { type Declaration, fn, type Module, moduleOf, type Plant, raw } from './program.ts';

const lowOf = ({ names, style }: Context): Declaration =>
  fn(style, names.low, () => 'return n + 1;');
const highOf = ({ names, style }: Context): Declaration =>
  fn(style, names.high, () => 'return n + 100;');

/** Uses both functions, so that both files are loaded whatever the change does. */
function keeper({ names, style }: Context): Module {
  const { both, low, high } = names;
  return moduleOf(`${both}.js`, [
    fn(style, both, (at) => `return ${at.call(low)}(n) - ${at.call(high)}(n);`, {
      uses: [low, high],
    }),
  ]);
}

export function changedCallee(context: Context): Plant {
  const { names, style, variant } = context;
  const { work, low, high, both } = names;
  if (variant !== 0) {
    const one = (method: string): readonly Module[] => [
      moduleOf(`${work}.js`, [fn(style, work, () => `return Math.${method}(n, 5);`)]),
    ];
    return planted(context, one('min'), one('max'), [work]);
  }
  const one = (callee: string): readonly Module[] => [
    moduleOf(`${low}.js`, [lowOf(context)]),
    moduleOf(`${high}.js`, [highOf(context)]),
    keeper(context),
    moduleOf(`${work}.js`, [
      fn(style, work, (at) => `return ${at.call(callee)}(n);`, { uses: [callee] }),
    ]),
  ];
  return planted(context, one(low), one(high), [work], { publics: [both] });
}

/** The function text is the same on both sides. Only the import that it needs was missing. */
export function freeName(context: Context): Plant {
  const { names, style, variant } = context;
  const { work, low } = names;
  const missing = variant === 0 ? low : 'LIMIT';
  const target = variant === 0 ? lowOf(context) : raw('LIMIT', 'const LIMIT = 8;');
  const body = variant === 0 ? 'call' : 'value';
  const user = (forgotten: readonly string[]): Module =>
    moduleOf(
      `${work}.js`,
      [
        fn(
          style,
          work,
          (at) =>
            body === 'call' ? `return ${at.call(low)}(n) * 2;` : `return n + ${at.value('LIMIT')};`,
          { uses: [missing] },
        ),
      ],
      { forgotten },
    );
  const helper = moduleOf(`${missing.toLowerCase()}.js`, [target]);
  return planted(context, [user([missing])], [helper, user([])], [work], {
    change: 'now_resolves',
  });
}

/** A file in the middle passes on another function under the same name. */
export function reexportTarget(context: Context): Plant {
  const { names, style, variant } = context;
  const { work, low, high, both, pick } = names;
  const passed = variant === 0 ? pick : work;
  const user = moduleOf(`${work}.js`, [
    fn(style, work, (at) => `return ${at.call(pick)}(n) * 2;`, { uses: [pick] }),
  ]);
  const one = (name: string): readonly Module[] => [
    moduleOf(`${low}.js`, [lowOf(context)]),
    moduleOf(`${high}.js`, [highOf(context)]),
    keeper(context),
    moduleOf('barrel.js', [], { reexports: [{ name, as: passed }] }),
    ...(variant === 0 ? [user] : []),
  ];
  const plant = planted(context, one(low), one(high), variant === 0 ? [work] : null, {
    change: variant === 0 ? 'resolves_elsewhere' : null,
    publics: [both],
  });
  if (variant === 0) return plant;
  const { direct = [] } = plant.consumers;
  return { ...plant, consumers: { direct } };
}

/** The function lives in another folder in the new version, and in variant 1 it also changed. */
export function movedFile(context: Context): Plant {
  const { names, style, variant } = context;
  const { work, low } = names;
  const one = (file: string, body: string): readonly Module[] => [
    moduleOf(file, [fn(style, low, () => body)]),
    moduleOf(`${work}.js`, [
      fn(style, work, (at) => `return ${at.call(low)}(n) * 2;`, { uses: [low] }),
    ]),
  ];
  const after = variant === 0 ? 'return n - 7;' : 'return n - 8;';
  return planted(
    context,
    one(`${low}.js`, 'return n - 7;'),
    one(`deep/${low}.js`, after),
    variant === 0 ? [] : [low],
  );
}
