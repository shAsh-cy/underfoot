import { fileURLToPath } from 'node:url';

const inBench = (target: string): string => fileURLToPath(new URL(target, import.meta.url));

/** Everything that is fetched or installed. It is ignored by git. */
export const CACHE = inBench('../.cache/bench');
export const TARBALLS = `${CACHE}/tarballs`;

/**
 * Where a results file goes. Results of the crude engine never land beside the published ones.
 */
export const resultsFile = (name: string, complete: boolean): string =>
  complete ? inBench(`./results/${name}.json`) : `${CACHE}/crude/${name}.json`;
