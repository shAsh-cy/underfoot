/** Reads what V8 wrote and says which functions ran, and whether a call of the script ran them. */
import { fileURLToPath } from 'node:url';

interface Range {
  readonly startOffset: number;
  readonly endOffset: number;
  readonly count: number;
}

export interface CoverageReport {
  readonly result: readonly {
    readonly url: string;
    readonly functions: readonly {
      readonly functionName: string;
      readonly ranges: readonly Range[];
    }[];
  }[];
}

export interface Executed {
  /** Path below the install folder. */
  readonly file: string;
  readonly name: string;
  readonly start: number;
  readonly end: number;
  /** `use` when it ran more often than importing alone makes it run. */
  readonly phase: 'use' | 'load';
}

type Counted = Omit<Executed, 'phase'> & { readonly count: number };

/** V8 counts field initialisers as functions. In the source they are values, not functions. */
const SYNTHETIC = /^<(?:instance_members|static)_initializer>$/;

/** Functions with a count, without the function that stands for the module itself. */
export function countsIn(reports: readonly CoverageReport[], folder: string): readonly Counted[] {
  const files = reports.flatMap(({ result }) => result);
  return files.flatMap(({ url, functions }) => {
    const path = url.startsWith('file:') ? fileURLToPath(url) : '';
    if (!path.startsWith(`${folder}/node_modules/`)) return [];
    const file = path.slice(folder.length + 1);
    return functions.flatMap(({ functionName: name, ranges }, index): readonly Counted[] => {
      const [whole] = ranges;
      const isModule = index === 0 && name === '' && whole?.startOffset === 0;
      if (whole === undefined || whole.count === 0 || isModule || SYNTHETIC.test(name)) return [];
      return [{ file, name, start: whole.startOffset, end: whole.endOffset, count: whole.count }];
    });
  });
}

const keyOf = (one: Counted): string => `${one.file}:${one.start}:${one.end}`;

export function executedIn(
  whole: readonly Counted[],
  importing: readonly Counted[],
): readonly Executed[] {
  const loads = new Map(importing.map((one) => [keyOf(one), one.count]));
  return whole.map((one) => {
    const { file, name, start, end, count } = one;
    return { file, name, start, end, phase: count > (loads.get(keyOf(one)) ?? 0) ? 'use' : 'load' };
  });
}
