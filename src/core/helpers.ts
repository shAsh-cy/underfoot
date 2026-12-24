/** Packages that hold the helpers of a compiler, one in each file. */
const HELPER_FILE =
  /^(?:babel-runtime|@babel\/runtime(?:-corejs[23])?|@swc\/helpers)\/(?:.*\/)?(\w+)(?:\.[cm]?js)?$/;

/** The helper that a file of such a package holds: `@babel/runtime/helpers/createClass`. */
export function helperIn(specifier: string): string | null {
  const name = HELPER_FILE.exec(specifier)?.[1];
  return name === undefined ? null : helperName(name.replace(/^_*(?=\w)/, '_'));
}

const SNAKE = /^_+[a-z]+(?:_[a-z]+)+$/;

/** SWC writes the helpers of Babel in another way: `_create_class` for `_createClass`. */
export const helperName = (name: string): string =>
  SNAKE.test(name)
    ? name.replace(/(?<=[a-z])_([a-z])/g, (_, letter: string) => letter.toUpperCase())
    : name;

/** Helpers that give back the object which they got first and changed. */
const GIVES_FIRST = new Set([
  '__assign',
  '__spreadProps',
  '__spreadValues',
  '_assertThisInitialized',
  '_createClass',
  '_defineProperty',
  '_extends',
  '_inherits',
  '_objectSpread',
  '_objectSpreadProps',
]);

export const givesFirst = (helper: string): boolean => GIVES_FIRST.has(helper);

/** Helpers that hand a class, or members of it, to decorators. */
const DECORATING = /^_+(?:(?:es|ts)?[dD]ecorate(?:Class|Element)?|apply(?:Decs|Decorat)\w*)$/;

export const isDecorating = (helper: string): boolean => DECORATING.test(helper);
