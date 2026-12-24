/** The workflow file that the home page offers. The README has to show the same one. */
import { NAME, REPOSITORY, SLUG } from '../../src/product.ts';

export interface Pin {
  /** Full hash of a commit on `main`. Each one holds the bundle that the Action runs. */
  readonly commit: string;
  /** False when nobody named a commit. The hash is all zeros then, and the page says so. */
  readonly isReal: boolean;
}

/** GitHub names the commit when it builds the site. A build on another machine has none. */
export function pinFor(commit: string | undefined): Pin {
  const isReal = commit !== undefined && /^[\da-f]{40}$/.test(commit) && !/^0+$/.test(commit);
  return { commit: isReal ? commit : '0'.repeat(40), isReal };
}

/** The merge commit and the one before it are enough, so two commits are fetched. */
export const workflowText = ({ commit }: Pin): string => `name: ${NAME}
on:
  pull_request:
    paths: ['**/package-lock.json', '**/pnpm-lock.yaml', '**/package.json']
permissions: {}
jobs:
  ${SLUG}:
    runs-on: ubuntu-latest
    timeout-minutes: 10
    permissions:
      contents: read
      pull-requests: write
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          fetch-depth: 2
          persist-credentials: false
      - uses: ${REPOSITORY}@${commit} # main
`;
