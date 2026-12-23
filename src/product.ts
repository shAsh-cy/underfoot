/** The only file that knows the product name, the repository and the limits. */
export const NAME = 'Underfoot';
export const SLUG = 'underfoot';
export const OWNER = 'shAsh-cy';

export const REPOSITORY = `${OWNER}/${SLUG}`;
export const REPOSITORY_URL = `https://github.com/${REPOSITORY}`;
export const SITE_BASE = `/${SLUG}/`;
export const SITE_ORIGIN = `https://${OWNER.toLowerCase()}.github.io`;
export const SITE_URL = `${SITE_ORIGIN}${SITE_BASE}`;
export const REPORT_URL = `${SITE_URL}report/`;
export const EVIDENCE_URL = `${SITE_URL}evidence/`;
export const NPX_COMMAND = `npx github:${REPOSITORY}`;
export const DRIFT_URL = 'https://github.com/trydrift/drift';

export const REGISTRY_ORIGIN = 'https://registry.npmjs.org';

/** Finds our own comment on a pull request. */
export const COMMENT_MARKER = `<!-- ${SLUG}:report -->`;

const MEGABYTE = 1024 * 1024;

export const LIMITS = {
  compressedBytes: 30 * MEGABYTE,
  unpackedBytes: 200 * MEGABYTE,
  files: 20_000,
  parsedFileBytes: 5 * MEGABYTE,
  compressionRatio: 100,
  /** Wall clock for one package pair, checked between files. */
  analysisMs: 60_000,
  /** Nesting depth at which a file is treated as unreadable. */
  syntaxDepth: 1_500,
  /** How many dependency levels below the bumped package are followed. */
  dependencyLevels: 1,
  fragmentBytes: 8 * 1024,
  commentRows: 20,
  cacheBytes: 200 * MEGABYTE,
  lockfileBytes: 50 * MEGABYTE,
  metadataBytes: 60 * MEGABYTE,
} as const;

export type Limits = { readonly [Key in keyof typeof LIMITS]: number };
