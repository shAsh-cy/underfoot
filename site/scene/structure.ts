import type { Block, BuildStructure } from './contract.ts';

/** Placeholder: one row of files. The real layout replaces it behind the same signature. */
export const buildStructure: BuildStructure = (result, options) => {
  const shown = result.callSites.slice(0, options.maxFiles);
  const blocks: readonly Block[] = shown.map((site, index) => ({
    key: `file-${index}`,
    kind: 'file',
    label: `${site.file}:${site.line}`,
    title: `${site.file}, line ${site.line}`,
    note: null,
    x: index * 3,
    width: 2.8,
    row: 0,
    rows: 1,
    loose: false,
    leans: false,
    sites: [index],
  }));
  return {
    result: result.kind,
    blocks,
    rests: [],
    columns: Math.max(3, shown.length * 3),
    rows: 1,
    hiddenSites: result.callSites.length - shown.length,
    hiddenTowers: 0,
    description: `${shown.length} files`,
  };
};
