import type { AnalyzeInput, Consumer, ImportMode, Use } from './model.ts';

const isModule = (specifier: string, mode: ImportMode, use: Use): boolean =>
  use.specifier === specifier && use.mode === mode;

/** The first line of a file that writes the module name between quotes. */
function lineOf(consumer: Consumer, file: string, specifier: string): number {
  const text = consumer.kind === 'files' ? consumer.files.find(({ path }) => path === file) : null;
  const lines = text?.text.split('\n') ?? [];
  const index = lines.findIndex((line) =>
    ['"', "'", '`'].some((quote) => line.includes(`${quote}${specifier}${quote}`)),
  );
  return index + 1;
}

/**
 * One use for each file and module that is imported, for code that runs because of the import
 * itself. Files that import only for the effect have such a use already.
 */
export function importUses(
  { consumer, after }: AnalyzeInput,
  uses: readonly Use[],
): readonly Use[] {
  const found = new Map<string, Use>();
  // A package without any export can still be there for what it does when it is loaded.
  const whole =
    consumer.kind === 'exports' ? [{ file: '', specifier: after.name, mode: consumer.mode }] : uses;
  for (const { file, specifier, mode } of whole) {
    const key = JSON.stringify([file, specifier, mode]);
    const hasOwn = uses.some(
      (one) => one.file === file && one.use === 'import' && isModule(specifier, mode, one),
    );
    if (hasOwn || found.has(key)) continue;
    found.set(key, {
      file,
      line: lineOf(consumer, file, specifier),
      column: 0,
      name: specifier,
      use: 'import',
      specifier,
      mode,
      members: [],
      memberOnValue: null,
    });
  }
  return [...found.values()];
}
