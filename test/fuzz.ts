import * as fc from 'fast-check';

/** How many examples each fuzz test tries. `FUZZ_RUNS=100000` looks longer. */
const RUNS = Number(process.env.FUZZ_RUNS ?? 200);

/** Runs a property. A run that found something prints the seed that finds it again. */
export async function fuzz<Values>(property: fc.Property<Values>): Promise<void> {
  await fc.assert(property, { numRuns: RUNS });
}

/** Long enough for many runs on a busy machine. */
export const FUZZ_TIMEOUT = 20_000 + RUNS * 50;

export interface Edit {
  readonly at: number;
  readonly cut: number;
  readonly put: string;
}

/** A few edits at any place of a text, with pieces that matter to its format. */
export const edits = (pieces: readonly string[]): fc.Arbitrary<readonly Edit[]> =>
  fc.array(
    fc.record({
      at: fc.double({ min: 0, max: 1, noNaN: true }),
      cut: fc.oneof(fc.constant(0), fc.nat(12)),
      put: fc.oneof(fc.constantFrom('', ...pieces), fc.string({ maxLength: 4 })),
    }),
    { minLength: 1, maxLength: 6 },
  );

export const applyEdits = (text: string, all: readonly Edit[]): string =>
  all.reduce((now, { at, cut, put }) => {
    const start = Math.floor(at * now.length);
    return `${now.slice(0, start)}${put}${now.slice(start + cut)}`;
  }, text);
