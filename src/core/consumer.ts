import type { FindUses } from './model.ts';

/** Placeholder: finds nothing until the consumer scan lands. */
export const findUses: FindUses = () => ({ uses: [], typeUses: [], unparsed: [] });
