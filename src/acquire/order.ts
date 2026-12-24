/** Order by code unit, which is the same on every machine, unlike the order of a language. */
export const byCodeUnit = (a: string, b: string): number => (a === b ? 0 : a < b ? -1 : 1);
