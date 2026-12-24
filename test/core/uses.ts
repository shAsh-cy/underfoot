import type { FindUses, Use } from '../../src/core/model.ts';

/** Stands in for the scan of the user's code. A test writes its uses down as JSON. */
export const findUses: FindUses = (consumer) => {
  const uses: readonly Use[] = consumer.files.flatMap(({ text }) => JSON.parse(text));
  return { uses, typeUses: [], unparsed: [] };
};
